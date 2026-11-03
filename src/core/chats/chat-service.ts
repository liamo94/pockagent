import { generateText, streamText, type ModelMessage, type UserContent } from 'ai'
import { messageText, PartsBuilder, textParts } from '@shared/message-parts'
import type { AppEvent, AttachmentInput, Chat, ChatStatus, Message } from '@shared/types'
import { describeError } from '../ai/errors'
import { pickTitleModel } from '../ai/models/model-lists'
import type { ProviderRegistry } from '../ai/models/registry'
import type { SettingsStore } from '../settings/settings-store'
import type { ChatStore } from '../storage/chat-store'

interface Deps {
  store: ChatStore
  providers: ProviderRegistry
  settings: SettingsStore
  emit: (event: AppEvent) => void
  /** Whether the window is on screen; a chat only counts as seen when it is. */
  isWindowVisible: () => boolean
  /** Called when a reply finishes while you weren't looking at it. */
  onUnseenReply: (chat: Chat, message: Message) => void
  onStatusesChanged: (statuses: Record<string, ChatStatus>) => void
}

const TITLE_PROMPT =
  'Write a 3 to 5 word title for this conversation. Reply with the title only: no quotes, no full stop.'

const firstLine = (text: string, max: number): string => {
  const line = text.trim().split('\n')[0] ?? ''
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

/** Sends messages, streams replies, and tracks which chats are streaming, unread or failed. */
export class ChatService {
  private runs = new Map<string, AbortController>()
  private statuses = new Map<string, ChatStatus>()
  private viewing: string | null = null

  constructor(private deps: Deps) {}

  async send(chatId: string, text: string, attachments: AttachmentInput[]): Promise<void> {
    if (this.runs.has(chatId)) throw new Error('Wait for the current reply, or stop it first.')
    const { store, emit } = this.deps
    const message = await store.addMessage({ chatId, role: 'user', parts: textParts(text), attachments })
    emit({ type: 'message-added', message })

    // Until a model writes a title, the chat is named after its first message.
    const chat = await store.getChat(chatId)
    if (chat?.titleSource === 'pending' && chat.title === 'New chat') {
      const fallback = firstLine(text, 50) || attachments[0]?.name || 'New chat'
      await store.updateChat(chatId, { title: fallback })
    }
    emit({ type: 'chats-changed' })
    void this.reply(chatId)
  }

  async regenerate(chatId: string): Promise<void> {
    if (this.runs.has(chatId)) return
    const messages = await this.deps.store.listMessages(chatId)
    const last = messages.at(-1)
    if (!last) return
    if (last.role === 'assistant') await this.deps.store.deleteMessagesFrom(chatId, last.id)
    this.deps.emit({ type: 'messages-changed', chatId })
    void this.reply(chatId)
  }

  /** Replaces the text of your last message and asks again. Its attachments stay. */
  async editLast(chatId: string, text: string): Promise<void> {
    if (this.runs.has(chatId)) return
    const { store } = this.deps
    const messages = await store.listMessages(chatId)
    const index = messages.findLastIndex((m) => m.role === 'user')
    const lastUser = messages[index]
    if (!lastUser) return
    const after = messages[index + 1]
    if (after) await store.deleteMessagesFrom(chatId, after.id)
    await store.updateMessage(lastUser.id, { parts: textParts(text) })
    this.deps.emit({ type: 'messages-changed', chatId })
    void this.reply(chatId)
  }

  stop(chatId: string): void {
    this.runs.get(chatId)?.abort()
  }

  isRunning(chatId: string): boolean {
    return this.runs.has(chatId)
  }

  async deleteChat(chatId: string): Promise<void> {
    this.stop(chatId)
    await this.deps.store.deleteChat(chatId)
    this.setStatus(chatId, null)
    this.deps.emit({ type: 'chats-changed' })
  }

  /** The UI reports which chat is open; seeing a chat clears its unread or error dot. */
  setViewing(chatId: string | null): void {
    this.viewing = chatId
    this.markSeen()
  }

  /** Call when the window appears. */
  markSeen(): void {
    const id = this.viewing
    if (id && this.deps.isWindowVisible() && this.statuses.get(id) !== 'streaming') this.setStatus(id, null)
  }

  getStatuses(): Record<string, ChatStatus> {
    return Object.fromEntries(this.statuses)
  }

  private isSeen(chatId: string): boolean {
    return this.viewing === chatId && this.deps.isWindowVisible()
  }

  private setStatus(chatId: string, status: ChatStatus | null): void {
    if ((this.statuses.get(chatId) ?? null) === status) return
    if (status) this.statuses.set(chatId, status)
    else this.statuses.delete(chatId)
    const statuses = this.getStatuses()
    this.deps.emit({ type: 'statuses', statuses })
    this.deps.onStatusesChanged(statuses)
  }

  private async reply(chatId: string): Promise<void> {
    // Registered before the first await, so a second send can't slip in.
    const controller = new AbortController()
    this.runs.set(chatId, controller)
    this.setStatus(chatId, 'streaming')
    try {
      await this.streamReply(chatId, controller)
    } catch (error) {
      // Something failed before the reply could be saved (e.g. the database); don't leave the chat stuck.
      this.deps.emit({ type: 'toast', kind: 'error', message: describeError(error) })
      this.setStatus(chatId, null)
    } finally {
      this.runs.delete(chatId)
    }
  }

  private async streamReply(chatId: string, controller: AbortController): Promise<void> {
    const { store, providers, settings, emit } = this.deps
    const chat = await store.getChat(chatId)
    if (!chat) {
      this.setStatus(chatId, null)
      return
    }
    const history = await this.toModelMessages(await store.listMessages(chatId))

    let message = await store.addMessage({
      chatId,
      role: 'assistant',
      parts: [],
      model: chat.model,
      status: 'streaming',
    })
    emit({ type: 'message-added', message })

    const parts = new PartsBuilder()
    let error: string | null = null
    try {
      const result = streamText({
        model: providers.languageModel(chat.model),
        instructions: settings.settings.systemPrompt.trim() || undefined,
        messages: history,
        abortSignal: controller.signal,
        onError: () => {}, // errors arrive as stream parts below
      })
      for await (const part of result.fullStream) {
        if (part.type === 'text-delta' || part.type === 'reasoning-delta') {
          const update = parts.append(part.type === 'text-delta' ? 'text' : 'reasoning', part.text)
          emit({ type: 'message-delta', chatId, messageId: message.id, update })
        } else if (part.type === 'error') {
          throw part.error
        }
      }
    } catch (caught) {
      if (!controller.signal.aborted) error = describeError(caught)
    }

    const status = controller.signal.aborted ? 'stopped' : error ? 'error' : 'complete'
    message = await store.updateMessage(message.id, { parts: parts.parts, status, error })
    this.runs.delete(chatId)
    emit({ type: 'message-updated', message })
    emit({ type: 'chats-changed' })

    if (this.isSeen(chatId) || status === 'stopped') {
      this.setStatus(chatId, null)
    } else {
      this.setStatus(chatId, status === 'error' ? 'error' : 'unread')
      const latest = await store.getChat(chatId)
      if (latest) this.deps.onUnseenReply(latest, message)
    }

    if (status === 'complete' && chat.titleSource === 'pending') void this.writeTitle(chat, history, messageText(parts))
  }

  private async writeTitle(chat: Chat, history: ModelMessage[], reply: string): Promise<void> {
    const { store, providers, emit } = this.deps
    const firstUser = history.find((m) => m.role === 'user')
    const question =
      typeof firstUser?.content === 'string'
        ? firstUser.content
        : ((firstUser?.content as Exclude<UserContent, string> | undefined)
            ?.flatMap((p) => (p.type === 'text' ? [p.text] : []))
            .join('\n') ?? '')
    try {
      const { text } = await generateText({
        model: providers.languageModel(pickTitleModel(providers.models(), chat.model)),
        instructions: TITLE_PROMPT,
        prompt: `User: ${question.slice(0, 2000)}\n\nAssistant: ${reply.slice(0, 1000)}`,
        maxOutputTokens: 30,
      })
      const title = firstLine(text.replace(/^[\s"'“”‘’]+|[\s"'“”‘’.]+$/g, ''), 60)
      const current = await store.getChat(chat.id)
      // You may have renamed it while the title was being written.
      if (title && current?.titleSource === 'pending') {
        await store.updateChat(chat.id, { title, titleSource: 'auto' })
        emit({ type: 'chats-changed' })
      }
    } catch {
      // The first-message title stays; no need to bother you about it.
    }
  }

  /** Converts saved messages into what the model sees. Failed or empty replies are left out. */
  private async toModelMessages(messages: Message[]): Promise<ModelMessage[]> {
    const result: ModelMessage[] = []
    for (const m of messages) {
      const text = messageText(m)
      if (m.role === 'assistant') {
        if (text) result.push({ role: 'assistant', content: text })
        continue
      }
      if (m.attachments.length === 0) {
        result.push({ role: 'user', content: text })
        continue
      }
      const parts: Exclude<UserContent, string> = []
      for (const a of m.attachments) {
        const stored = await this.deps.store.getAttachmentData(a.id)
        if (!stored) continue
        if (a.kind === 'image') {
          parts.push({ type: 'file', data: stored.data, mediaType: stored.mediaType })
        } else {
          const body = new TextDecoder().decode(stored.data)
          parts.push({ type: 'text', text: `<file name="${a.name}">\n${body}\n</file>` })
        }
      }
      if (text) parts.push({ type: 'text', text })
      result.push({ role: 'user', content: parts })
    }
    return result
  }
}
