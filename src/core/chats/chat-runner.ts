import { messageText, PartsBuilder, type PartUpdate } from '@shared/message-parts'
import type { AppEvent, Chat, Message } from '@shared/types'
import { buildContext } from '../ai/context/build-context'
import { describeError } from '../ai/errors'
import { runAgent, type AgentEvent } from '../ai/loop/agent-loop'
import type { ProviderRegistry } from '../ai/models/registry'
import type { Approver } from '../ai/tools/approval'
import type { ToolRegistry } from '../ai/tools/tool'
import type { SettingsStore } from '../settings/settings-store'
import type { ChatStore } from '../storage/chat-store'
import type { StatusTracker } from './status-tracker'
import type { Titler } from './titler'

export interface RunnerDeps {
  store: ChatStore
  providers: Pick<ProviderRegistry, 'languageModel' | 'models'>
  settings: SettingsStore
  tools: ToolRegistry
  approve: Approver
  statuses: StatusTracker
  titler: Titler
  emit: (event: AppEvent) => void
  /** Called when a reply finishes while you weren't looking at it. */
  onUnseenReply: (chat: Chat, message: Message) => void
}

/**
 * Runs one reply for a chat: builds the context, runs the agent loop, and saves what comes back
 * as message parts, streaming each change to the UI. One run per chat at a time.
 */
export class ChatRunner {
  private runs = new Map<string, AbortController>()

  constructor(private deps: RunnerDeps) {}

  isRunning(chatId: string): boolean {
    return this.runs.has(chatId)
  }

  stop(chatId: string): void {
    this.runs.get(chatId)?.abort()
  }

  /** Starts a reply in the background. */
  start(chatId: string): void {
    // Registered before the first await, so a second send can't slip in.
    const controller = new AbortController()
    this.runs.set(chatId, controller)
    this.deps.statuses.set(chatId, 'streaming')
    void this.run(chatId, controller)
      .catch((error) => {
        // Something failed before the reply could be saved (e.g. the database); don't leave the chat stuck.
        this.deps.emit({ type: 'toast', kind: 'error', message: describeError(error) })
        this.deps.statuses.set(chatId, null)
      })
      // Only if it's still ours: a new run can start once this one has saved its reply.
      .finally(() => {
        if (this.runs.get(chatId) === controller) this.runs.delete(chatId)
      })
  }

  private async run(chatId: string, controller: AbortController): Promise<void> {
    const { store, providers, settings, emit } = this.deps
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

    let message = await store.addMessage({
      chatId,
      role: 'assistant',
      parts: [],
      model: chat.model,
      status: 'streaming',
    })
    emit({ type: 'message-added', message })

    const parts = new PartsBuilder()
    const send = (update: PartUpdate | null): void => {
      if (update) emit({ type: 'message-delta', chatId, messageId: message.id, update })
    }
    const onEvent = (event: AgentEvent): void => {
      if (event.type === 'text' || event.type === 'reasoning') send(parts.append(event.type, event.text))
      else if (event.type === 'tool-call') send(parts.add({ ...event, type: 'tool' }))
      else {
        const { toolCallId, ...change } = event
        send(parts.updateTool(toolCallId, { ...change, type: 'tool' }))
      }
    }

    let error: string | null = null
    let usage = null
    let finishReason = null
    try {
      const result = await runAgent(
        {
          chatId,
          model: await providers.languageModel(chat.model),
          ...context,
          tools: this.deps.tools.list(),
          approve: this.deps.approve,
          signal: controller.signal,
        },
        onEvent,
      )
      usage = result.usage
      finishReason = result.finishReason
    } catch (caught) {
      if (!controller.signal.aborted) error = describeError(caught)
    }

    const status = controller.signal.aborted ? 'stopped' : error ? 'error' : 'complete'
    if (status !== 'complete') finishReason = null
    message = await store.updateMessage(message.id, { parts: parts.parts, status, error, usage, finishReason })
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
