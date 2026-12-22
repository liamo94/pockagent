import type { CliLine, CliRequest } from '@shared/cli'
import { sameModel } from '@shared/model-ref'
import type { AppEvent, AttachmentInput } from '@shared/types'
import type { ShrinkPictures } from '../ai/context/office-pictures'
import type { ProviderRegistry } from '../ai/models/registry'
import type { ChatService } from '../chats/chat-service'
import type { QuickChats } from '../chats/quick-chats'
import type { ChatStore } from '../storage/chat-store'
import { cliAttachments } from './files'
import { ReplyLines } from './reply-lines'

export interface CliDeps {
  chats: Pick<ChatService, 'send' | 'stop' | 'isRunning'>
  quick: Pick<QuickChats, 'forCommandLine'>
  store: Pick<ChatStore, 'getChat' | 'listPersonas' | 'deleteChat'>
  providers: Pick<ProviderRegistry, 'models' | 'defaultModel'>
  /** Every event the app sends its window, as it's sent. */
  subscribe: (listener: (event: AppEvent) => void) => () => void
  openChat: (chatId: string | null) => void
  /** The window's checks on what's attached (its size, its kind). */
  checkAttachments: (attachments: AttachmentInput[]) => void
  /** Shrinks images on this Mac (the helper's `shrink`), or null where it can't. */
  shrink: ShrinkPictures | null
  /** The last chat the command line used, for `-c`. */
  lastChat: { get: () => Promise<string | null>; set: (chatId: string) => Promise<void> }
}

/** The terminal's end of one request: lines back, the end, and hearing it close (⌃C). */
export interface CliConnection {
  write: (line: CliLine) => void
  finish: (line?: CliLine) => void
  onClose: (listener: () => void) => void
}

/** How long a temporary chat's reply gets to wind down after Stop before the chat goes. */
const WIND_DOWN_MS = 10_000

/**
 * What the command-line tool asks the app (10.8), one request each: `ask` sends your words, what
 * was piped in and files given with `-f`, in a new chat, one you name, the last the command line
 * used (`-c`) or a temporary one, and streams the reply back; `open` shows the app or a chat;
 * `models` lists what `--model` takes. main/cli-server.ts carries it over the socket.
 */
export class CliRequests {
  constructor(private deps: CliDeps) {}

  async handle(request: CliRequest, connection: CliConnection): Promise<void> {
    if (request.command === 'open') {
      this.deps.openChat(request.chat ?? null)
      return connection.finish({ type: 'done', usage: null })
    }
    if (request.command === 'models') return this.models(connection)
    if (request.command === 'ask') return this.ask(request, connection)
    connection.finish({ type: 'error', message: 'pockagent doesn’t know that command.' })
  }

  /** Each model `--model` takes, as provider/model, the default marked. */
  private async models({ write, finish }: CliConnection): Promise<void> {
    const { providers } = this.deps
    const [models, chosen] = await Promise.all([providers.models(), providers.defaultModel()])
    for (const model of models) {
      write({
        type: 'model',
        id: `${model.providerId}/${model.modelId}`,
        name: model.name,
        isDefault: sameModel(model, chosen),
      })
    }
    finish({ type: 'done', usage: null })
  }

  private async ask(request: Extract<CliRequest, { command: 'ask' }>, connection: CliConnection): Promise<void> {
    const { chats, quick, store, providers } = this.deps
    const { write, finish } = connection
    // ⌃C in the terminal closes its end: from now on, as Stop would (CLI review: not only once sent).
    let closed = false
    let stop = (): void => {}
    connection.onClose(() => {
      closed = true
      stop()
    })
    const text = request.text.trim()
    const given = request.files ?? []
    if (!text && !request.piped && given.length === 0) return finish({ type: 'error', message: 'Say what to ask.' })
    const piped: AttachmentInput[] = request.piped
      ? [{ kind: 'text', name: 'Piped in.txt', mediaType: 'text/plain', data: new TextEncoder().encode(request.piped) }]
      : []
    const attachments = [...piped, ...(await cliAttachments(given, this.deps.shrink))]
    // As anything attached from the window is checked (its size), before a chat is made for it.
    this.deps.checkAttachments(attachments)
    let chatId = request.chat
    if (request.continue) {
      chatId = (await this.deps.lastChat.get()) ?? undefined
      const chat = chatId ? await store.getChat(chatId) : null
      if (!chat || chat.deletedAt !== null)
        return finish({ type: 'error', message: 'There’s no chat to carry on yet. Ask without -c first.' })
    }
    if (chatId) {
      const chat = await store.getChat(chatId)
      // A deleted chat is kept a while for Undo, but it isn't one to carry on.
      if (!chat || chat.deletedAt !== null) return finish({ type: 'error', message: `There’s no chat ${chatId}.` })
      // Checked before following it, or the reply already running would be printed as this one's.
      if (chats.isRunning(chatId))
        return finish({ type: 'error', message: 'That chat is still replying. Wait for it, or stop it first.' })
    } else {
      let model = null
      if (request.model) {
        const [providerId, ...rest] = request.model.split('/')
        const wanted = { providerId: providerId!, modelId: rest.join('/') }
        const found = (await providers.models()).find((m) => sameModel(m, wanted))
        if (!found)
          return finish({
            type: 'error',
            message: `There’s no model ${request.model} connected. pockagent models lists them.`,
          })
        model = { providerId: found.providerId, modelId: found.modelId }
      }
      if (closed) return
      chatId = await quick.forCommandLine({ model, temporary: !!request.temporary }, await store.listPersonas())
    }
    if (closed) return
    const id = chatId
    // A temporary chat goes once its reply has; any other is the one -c carries on.
    const temporary = !!request.temporary && !request.chat && !request.continue
    if (!temporary) await this.deps.lastChat.set(id)
    write({ type: 'chat', id })
    const reply = new ReplyLines(id, Date.now())
    let ended = false
    const end = (): void => {
      if (ended) return
      ended = true
      unsubscribe()
      if (temporary) void this.forget(id)
    }
    const unsubscribe = this.deps.subscribe((event) => {
      for (const line of reply.read(event)) {
        if (line.type === 'done' || line.type === 'error' || line.type === 'stopped') {
          stop = () => {}
          end()
          return finish(line)
        }
        write(line)
      }
    })
    stop = () => {
      chats.stop(id)
      end()
    }
    try {
      await chats.send(id, text || (piped.length ? 'Here’s what I piped in.' : ''), attachments)
    } catch (error) {
      // Not sent, so a reply running there isn't this one's to stop.
      stop = end
      throw error
    }
  }

  /** Deletes a temporary chat once its reply has wound down (a stopped one saves what it had). */
  private async forget(chatId: string): Promise<void> {
    const until = Date.now() + WIND_DOWN_MS
    while (this.deps.chats.isRunning(chatId) && Date.now() < until) await new Promise((r) => setTimeout(r, 100))
    await this.deps.store.deleteChat(chatId).catch(() => {})
  }
}
