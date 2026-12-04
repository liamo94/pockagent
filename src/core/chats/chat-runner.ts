import { messageText, PartsBuilder, type PartUpdate } from '@shared/message-parts'
import type { AppEvent, Chat, ErrorAction, FinishReason, Message, ModelRef, TokenUsage } from '@shared/types'
import { buildContext, type ModelContext } from '../ai/context/build-context'
import { dropOldest, shouldCompact } from '../ai/context/compaction'
import { estimateTokens } from '../ai/context/estimate-tokens'
import { classifyError, describeError, errorAction, type ErrorKind } from '../ai/errors'
import { runAgent, type AgentEvent } from '../ai/loop/agent-loop'
import { PROMPTS } from '../ai/prompts'
import type { ProviderRegistry } from '../ai/models/registry'
import type { Approver } from '../ai/tools/approval'
import type { ToolRegistry } from '../ai/tools/tool'
import type { SettingsStore } from '../settings/settings-store'
import type { ChatStore } from '../storage/chat-store'
import type { Compactor } from './compactor'
import type { StatusTracker } from './status-tracker'
import type { Titler } from './titler'

export interface RunnerDeps {
  store: ChatStore
  providers: Pick<ProviderRegistry, 'languageModel' | 'models' | 'billingUrl'>
  settings: SettingsStore
  tools: ToolRegistry
  approve: Approver
  statuses: StatusTracker
  titler: Titler
  compactor: Compactor
  emit: (event: AppEvent) => void
  /** Called when a reply finishes while you weren't looking at it. */
  onUnseenReply: (chat: Chat, message: Message) => void
}

interface Run {
  controller: AbortController
  /** The reply so far. Its parts are only saved when it finishes. */
  reply?: { messageId: string; parts: PartsBuilder }
}

/**
 * Runs one reply for a chat: builds the context, runs the agent loop, and saves what comes back
 * as message parts, streaming each change to the UI. One run per chat at a time.
 */
export class ChatRunner {
  private runs = new Map<string, Run>()

  constructor(private deps: RunnerDeps) {}

  isRunning(chatId: string): boolean {
    return this.runs.has(chatId)
  }

  stop(chatId: string): void {
    this.runs.get(chatId)?.controller.abort()
  }

  /** Summarises the chat's older messages now, as a run of its own so Stop works and sends wait. */
  async compact(chatId: string): Promise<void> {
    if (this.runs.has(chatId)) throw new Error('Wait for the current reply, or stop it first.')
    const run: Run = { controller: new AbortController() }
    this.runs.set(chatId, run)
    this.deps.statuses.set(chatId, 'streaming')
    try {
      const chat = await this.deps.store.getChat(chatId)
      if (!chat) return
      const messages = await this.deps.store.listMessages(chatId)
      const summary = await this.deps.compactor.compact(chat, messages, run.controller.signal)
      if (!summary) throw new Error('There’s nothing older to summarise yet.')
    } catch (error) {
      if (!run.controller.signal.aborted) throw error
    } finally {
      if (this.runs.get(chatId) === run) this.runs.delete(chatId)
      this.deps.statuses.set(chatId, null)
    }
  }

  /** Fills in the reply that's still streaming, so a chat opened mid-reply shows it so far. */
  withLiveParts(chatId: string, messages: Message[]): Message[] {
    const reply = this.runs.get(chatId)?.reply
    if (!reply) return messages
    return messages.map((m) => (m.id === reply.messageId ? { ...m, parts: [...reply.parts.parts] } : m))
  }

  /**
   * Starts a reply in the background. With `continuing`, a reply that was cut off, the new text
   * is added to that reply instead of a new one.
   */
  start(chatId: string, continuing?: Message): void {
    // Registered before the first await, so a second send can't slip in.
    const run: Run = { controller: new AbortController() }
    this.runs.set(chatId, run)
    this.deps.statuses.set(chatId, 'streaming')
    void this.run(chatId, run, continuing)
      .catch((error) => {
        // Something failed before the reply could be saved (e.g. the database); don't leave the chat stuck.
        this.deps.emit({ type: 'toast', kind: 'error', message: describeError(error) })
        this.deps.statuses.set(chatId, null)
      })
      // Only if it's still ours: a new run can start once this one has saved its reply.
      .finally(() => {
        if (this.runs.get(chatId) === run) this.runs.delete(chatId)
      })
  }

  private async run(chatId: string, run: Run, continuing?: Message): Promise<void> {
    const { store, providers, emit } = this.deps
    const { controller } = run
    const chat = await store.getChat(chatId)
    if (!chat) {
      this.deps.statuses.set(chatId, null)
      return
    }
    const saved = await store.listMessages(chatId)
    // The model that wrote the reply finishes it.
    const model = continuing?.model ?? chat.model
    let context = await this.fitContext(chat, model, run, continuing)
    if (!context) {
      // Stopped while the older messages were being summarised. Saved as a stopped reply, as Stop
      // anywhere else is, so Regenerate is there. A cut-off reply being continued stays as it was.
      if (!continuing) {
        const stopped = await store.addMessage({ chatId, role: 'assistant', parts: [], model, status: 'stopped' })
        emit({ type: 'message-added', message: stopped })
      }
      this.deps.statuses.set(chatId, null)
      return
    }

    let message: Message
    if (continuing) {
      message = await store.updateMessage(continuing.id, { status: 'streaming', finishReason: null })
      emit({ type: 'message-updated', message })
    } else {
      message = await store.addMessage({ chatId, role: 'assistant', parts: [], model, status: 'streaming' })
      emit({ type: 'message-added', message })
    }

    const parts = new PartsBuilder(message.parts)
    run.reply = { messageId: message.id, parts }
    const send = (update: PartUpdate | null): void => {
      if (update) emit({ type: 'message-delta', chatId, messageId: message.id, update })
    }
    const onEvent = (event: AgentEvent): void => {
      if (event.type === 'text' || event.type === 'reasoning') send(parts.append(event.type, event.text))
      else if (event.type === 'tool-call') send(parts.add({ ...event, type: 'tool' }))
      else if (event.type === 'retrying') {
        const retry = { reason: event.reason, attempt: event.attempt, at: Date.now() + event.delay }
        emit({ type: 'message-retrying', chatId, messageId: message.id, retry })
      } else {
        const { toolCallId, ...change } = event
        send(parts.updateTool(toolCallId, { ...change, type: 'tool' }))
      }
    }

    let error: string | null = null
    let failure: ErrorKind | null = null
    let action: ErrorAction | null = null
    let usage: TokenUsage | null = null
    let finishReason: FinishReason | null = null
    const partsBefore = parts.parts.length
    let refused = false
    for (;;) {
      try {
        const result = await runAgent(
          {
            chatId,
            model: await providers.languageModel(model),
            ...context,
            tools: this.deps.tools.list(),
            approve: this.deps.approve,
            signal: controller.signal,
          },
          onEvent,
        )
        usage = continuing?.usage ? sumUsage(continuing.usage, result.usage) : result.usage
        finishReason = result.finishReason
      } catch (caught) {
        if (controller.signal.aborted) break
        const { kind, message } = classifyError(caught)
        failure = kind
        // The estimate ran low and the provider refused the chat as too long. Summarise and try
        // once more, as long as nothing has streamed yet.
        if (kind === 'too-long' && !refused && parts.parts.length === partsBefore) {
          refused = true
          const smaller = await this.compacted(chat, run, continuing).catch(() => null)
          if (smaller) {
            context = smaller
            continue
          }
          if (controller.signal.aborted) break
        }
        error = message
        action = errorAction(kind, providers.billingUrl(model.providerId))
      }
      break
    }

    let status: Message['status'] = controller.signal.aborted ? 'stopped' : error ? 'error' : 'complete'
    if (status !== 'complete') finishReason = null
    if (continuing && status !== 'complete') {
      // A Continue that stops or fails never makes the reply worse: it keeps the text it had, plus
      // any that arrived, and stays cut off so you can continue again. The error goes in a toast.
      if (error) {
        // Its usual sentence says to retry, but here Continue is what tries again.
        const said = failure === 'dropped' ? 'The connection dropped. Press Continue to get the rest.' : error
        emit({ type: 'toast', kind: 'error', message: `Couldn’t continue the reply. ${said}` })
      }
      status = 'complete'
      finishReason = 'length'
      error = null
      action = null
      usage = continuing.usage
    }
    message = await store.updateMessage(message.id, {
      parts: parts.parts,
      status,
      error,
      errorAction: action,
      usage,
      finishReason,
    })
    this.runs.delete(chatId)
    emit({ type: 'message-updated', message })
    emit({ type: 'chats-changed' })

    if (this.deps.statuses.finished(chatId, status)) {
      const latest = await store.getChat(chatId)
      if (latest) this.deps.onUnseenReply(latest, message)
    }

    if (status === 'complete' && chat.titleSource === 'pending') {
      const question = saved.find((m) => m.role === 'user')
      void this.deps.titler.write(chat, question ? messageText(question) : '', messageText(message))
    }
  }

  /** What the model is sent for this run: the saved chat, plus a request to go on when continuing. */
  private async contextFor(chatId: string, continuing?: Message): Promise<ModelContext> {
    const { store, settings } = this.deps
    const context = await buildContext({
      messages: await store.listMessages(chatId),
      systemPrompt: settings.settings.systemPrompt,
      loadAttachment: (id) => store.getAttachmentData(id),
    })
    // The model sees its cut-off reply, then a request to go on that you never see.
    if (continuing) context.messages.push({ role: 'user', content: PROMPTS.continue })
    return context
  }

  /**
   * The context, made to fit the model when it nearly doesn't: first by summarising the older
   * messages, then, if that fails or isn't enough, by leaving out the oldest. Null if you stopped
   * the run while it was summarising.
   */
  private async fitContext(chat: Chat, model: ModelRef, run: Run, continuing?: Message): Promise<ModelContext | null> {
    let context = await this.contextFor(chat.id, continuing)
    const info = (await this.deps.providers.models()).find(
      (m) => m.providerId === model.providerId && m.modelId === model.modelId,
    )
    const limits = info?.limits
    if (!limits || !shouldCompact(estimateTokens(context), limits)) return context

    let failure: unknown = null
    try {
      context = (await this.compacted(chat, run, continuing)) ?? context
    } catch (error) {
      if (run.controller.signal.aborted) return null
      failure = error
    }
    if (!shouldCompact(estimateTokens(context), limits)) return context

    const fitted = dropOldest(context, limits)
    if (fitted.dropped > 0) {
      this.deps.emit({
        type: 'toast',
        kind: 'info',
        message: failure
          ? `Couldn’t summarise the older messages (${describeError(failure)}), so the oldest messages were left out of this request.`
          : 'The oldest messages were left out of this request to make it fit.',
      })
    }
    return fitted.context
  }

  /** Summarises the older messages: the context with the summary in, or null if there was nothing to summarise. */
  private async compacted(chat: Chat, run: Run, continuing?: Message): Promise<ModelContext | null> {
    const messages = await this.deps.store.listMessages(chat.id)
    const summary = await this.deps.compactor.compact(chat, messages, run.controller.signal)
    return summary ? this.contextFor(chat.id, continuing) : null
  }
}

/** Both calls' tokens, for a reply written in two goes. */
function sumUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  const reasoning = (a.reasoningTokens ?? 0) + (b.reasoningTokens ?? 0)
  const cached = (a.cachedInputTokens ?? 0) + (b.cachedInputTokens ?? 0)
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    ...(reasoning ? { reasoningTokens: reasoning } : {}),
    ...(cached ? { cachedInputTokens: cached } : {}),
  }
}
