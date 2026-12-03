import { messageText, PartsBuilder, type PartUpdate } from '@shared/message-parts'
import type { AppEvent, Chat, ErrorAction, FinishReason, Message, TokenUsage } from '@shared/types'
import { buildContext } from '../ai/context/build-context'
import { classifyError, describeError, errorAction } from '../ai/errors'
import { runAgent, type AgentEvent } from '../ai/loop/agent-loop'
import { PROMPTS } from '../ai/prompts'
import type { ProviderRegistry } from '../ai/models/registry'
import type { Approver } from '../ai/tools/approval'
import type { ToolRegistry } from '../ai/tools/tool'
import type { SettingsStore } from '../settings/settings-store'
import type { ChatStore } from '../storage/chat-store'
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
    const { store, providers, settings, emit } = this.deps
    const { controller } = run
    const chat = await store.getChat(chatId)
    if (!chat) {
      this.deps.statuses.set(chatId, null)
      return
    }
    const saved = await store.listMessages(chatId)
    const context = await buildContext({
      messages: saved,
      systemPrompt: settings.settings.systemPrompt,
      loadAttachment: (id) => store.getAttachmentData(id),
    })
    // The model sees its cut-off reply, then a request to go on that you never see.
    if (continuing) context.messages.push({ role: 'user', content: PROMPTS.continue })
    // The model that wrote the reply finishes it.
    const model = continuing?.model ?? chat.model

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
    let action: ErrorAction | null = null
    let usage: TokenUsage | null = null
    let finishReason: FinishReason | null = null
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
      usage = continuing?.usage ? addUsage(continuing.usage, result.usage) : result.usage
      finishReason = result.finishReason
    } catch (caught) {
      if (!controller.signal.aborted) {
        const { kind, message } = classifyError(caught)
        error = message
        action = errorAction(kind, providers.billingUrl(model.providerId))
      }
    }

    const status = controller.signal.aborted ? 'stopped' : error ? 'error' : 'complete'
    if (status !== 'complete') finishReason = null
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
}

/** Both calls' tokens, for a reply written in two goes. */
function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  const reasoning = (a.reasoningTokens ?? 0) + (b.reasoningTokens ?? 0)
  const cached = (a.cachedInputTokens ?? 0) + (b.cachedInputTokens ?? 0)
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    ...(reasoning ? { reasoningTokens: reasoning } : {}),
    ...(cached ? { cachedInputTokens: cached } : {}),
  }
}
