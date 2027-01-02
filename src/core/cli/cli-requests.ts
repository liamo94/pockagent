import { stat } from 'node:fs/promises'
import type { CliAnswer, CliLine, CliRequest } from '@shared/cli'
import { sameModel } from '@shared/model-ref'
import { BUILT_IN_SHAPES, readSchema, savedShapes } from '@shared/structured'
import type { AppEvent, AttachmentInput, ModelRef, ReplyFormat, SavedPrompt, ToolAnswer } from '@shared/types'
import type { ShrinkPictures } from '../ai/context/office-pictures'
import type { ProviderRegistry } from '../ai/models/registry'
import type { ChatService } from '../chats/chat-service'
import type { QuickChats } from '../chats/quick-chats'
import type { ChatStore } from '../storage/chat-store'
import { chatAsMarkdown } from '../chats/export'
import { cliAttachments } from './files'
import { ReplyLines } from './reply-lines'
import { unlisted } from '@shared/hand-offs'

export interface CliDeps {
  chats: Pick<ChatService, 'send' | 'stop' | 'isRunning'>
  quick: Pick<QuickChats, 'forCommandLine' | 'commandLinePrompt'>
  store: Pick<
    ChatStore,
    'getChat' | 'listPersonas' | 'deleteChat' | 'listPrompts' | 'search' | 'listChats' | 'listMessages'
  >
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
  /** Answers a tool that waits, as its card would (Approvals.answer). False when it no longer waits. */
  answer: (chatId: string, toolCallId: string, answer: ToolAnswer) => Promise<boolean>
}

/** The terminal's end of one request: lines back, the end, what it sends after, and hearing it close (⌃C). */
export interface CliConnection {
  write: (line: CliLine) => void
  finish: (line?: CliLine) => void
  onClose: (listener: () => void) => void
  onMessage: (listener: (message: CliAnswer) => void) => void
}

/** How many chats `pockagent search` lists with no query. */
const LATEST = 20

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
    if (request.command === 'prompts') return this.prompts(connection)
    if (request.command === 'search') return this.search(request.query, connection)
    if (request.command === 'show') return this.show(request.chat, connection)
    if (request.command === 'forget') {
      const chat = await this.deps.store.getChat(request.chat)
      if (chat?.temporary) await this.forget(chat.id)
      return connection.finish({ type: 'done', usage: null })
    }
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

  /** Your saved prompts, by name, for `--prompt`. */
  private async prompts({ write, finish }: CliConnection): Promise<void> {
    const prompts = (await this.deps.store.listPrompts()).toSorted((a, b) => a.name.localeCompare(b.name))
    for (const prompt of prompts) write({ type: 'saved-prompt', name: prompt.name, shaped: !!prompt.shape })
    finish({ type: 'done', usage: null })
  }

  /**
   * Chats where what was said matches (the search ⌘K does), or the latest you've used without a
   * query: not deleted or temporary ones, which search leaves out too.
   */
  private async search(query: string, { write, finish }: CliConnection): Promise<void> {
    const { store } = this.deps
    if (query.trim()) {
      for (const r of await store.search(query.trim())) {
        const { chatId: id, title, snippet, lastActiveAt, archived } = r
        write({ type: 'found', id, title, snippet, lastActiveAt, done: archived })
      }
    } else {
      const latest = (await store.listChats())
        .filter((c) => c.deletedAt === null && !unlisted(c) && !c.archivedAt)
        .toSorted((a, b) => b.lastActiveAt - a.lastActiveAt)
        .slice(0, LATEST)
      for (const c of latest)
        write({ type: 'found', id: c.id, title: c.title, snippet: null, lastActiveAt: c.lastActiveAt, done: false })
    }
    finish({ type: 'done', usage: null })
  }

  /** A chat as Markdown, as Export… writes it: the one named, or the last the command line used. */
  private async show(named: string | undefined, { write, finish }: CliConnection): Promise<void> {
    const id = named ?? (await this.deps.lastChat.get())
    if (!id)
      return finish({ type: 'error', message: 'Say which chat: pockagent show ID (pockagent search finds one).' })
    const chat = await this.deps.store.getChat(id)
    if (!chat || chat.deletedAt !== null) return finish({ type: 'error', message: `There’s no chat ${id}.` })
    const { markdown } = await chatAsMarkdown(this.deps.store, await this.deps.providers.models(), id)
    write({ type: 'chat', id })
    write({ type: 'text', text: markdown })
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
    if (!text && !request.piped && given.length === 0 && !request.prompt)
      return finish({ type: 'error', message: 'Say what to ask.' })
    const prompt = request.prompt ? await this.findPrompt(request.prompt) : null
    const run = prompt ? await quick.commandLinePrompt(prompt, text) : null
    const format = request.schema ? await this.shape(request.schema) : (run?.format ?? null)
    if (request.folder) {
      const folder = await stat(request.folder).catch(() => null)
      if (!folder?.isDirectory()) return finish({ type: 'error', message: `${request.folder} isn’t a folder.` })
    }
    const piped: AttachmentInput[] = request.piped
      ? [{ kind: 'text', name: 'Piped in.txt', mediaType: 'text/plain', data: new TextEncoder().encode(request.piped) }]
      : []
    const attachments = [...piped, ...(await cliAttachments(given, this.deps.shrink)), ...(run?.files ?? [])]
    // As anything attached from the window is checked (its size), before a chat is made for it.
    this.deps.checkAttachments(attachments)
    let chatId = request.chat
    // Carrying on a temporary chat (pockagent chat's next message) mustn't make it -c's.
    let carriesOnTemporary = false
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
      carriesOnTemporary = chat.temporary
      // Checked before following it, or the reply already running would be printed as this one's.
      if (chats.isRunning(chatId))
        return finish({ type: 'error', message: 'That chat is still replying. Wait for it, or stop it first.' })
    } else {
      let model: ModelRef | null = run?.model ?? null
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
      chatId = await quick.forCommandLine(
        {
          model,
          temporary: !!request.temporary,
          folder: request.folder ?? null,
          // A saved prompt's own instructions, as running it in the window gives the chat.
          ...(prompt?.systemPrompt != null && { systemPrompt: prompt.systemPrompt }),
        },
        await store.listPersonas(),
      )
      // ⌃C while it was being made: nothing was sent, so it isn't left in your history empty.
      if (closed) return void (await store.deleteChat(chatId).catch(() => {}))
    }
    if (closed) return
    const id = chatId
    // A temporary chat goes once its reply has (unless pockagent chat keeps it); any other is the one -c carries on.
    const madeTemporary = !!request.temporary && !request.chat && !request.continue
    const temporary = madeTemporary && !request.keep
    if (!madeTemporary && !carriesOnTemporary) await this.deps.lastChat.set(id)
    write({ type: 'chat', id, ...(format && { shaped: true }) })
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
    // Your answer to a tool that waits, typed in the terminal; only this chat's calls.
    connection.onMessage((message) => {
      if (message.type === 'answer' && !ended) void this.deps.answer(id, message.toolCallId, message.answer)
    })
    const message = run?.message ?? (text || (piped.length ? 'Here’s what I piped in.' : ''))
    try {
      await chats.send(id, message, attachments, { format })
    } catch (error) {
      // Not sent, so a reply running there isn't this one's to stop.
      stop = end
      throw error
    }
  }

  /** A saved prompt by its name, any case, or the one name it starts (`--prompt sum` for Summarise). */
  private async findPrompt(name: string): Promise<SavedPrompt> {
    const prompts = await this.deps.store.listPrompts()
    const wanted = name.trim().toLowerCase()
    const exact = prompts.find((p) => p.name.toLowerCase() === wanted)
    if (exact) return exact
    const starting = prompts.filter((p) => p.name.toLowerCase().startsWith(wanted))
    if (starting.length === 1) return starting[0]!
    if (starting.length > 1)
      throw new Error(`“${name}” could be ${starting.map((p) => `“${p.name}”`).join(' or ')}. Say which.`)
    throw new Error(`There’s no saved prompt “${name}”. pockagent prompts lists them.`)
  }

  /** The shape `--schema` names: a JSON Schema's text, or a shape the app has by name (any case). */
  private async shape(schema: NonNullable<Extract<CliRequest, { command: 'ask' }>['schema']>): Promise<ReplyFormat> {
    if ('text' in schema) {
      const read = readSchema(schema.text)
      if ('error' in read) throw new Error(`--schema: ${read.error}`)
      return { name: schema.name, schema: read.schema }
    }
    const shapes = [...BUILT_IN_SHAPES, ...savedShapes(await this.deps.store.listPrompts())]
    const found = shapes.find((s) => s.name.toLowerCase() === schema.shape.trim().toLowerCase())
    if (!found)
      throw new Error(`--schema takes a JSON Schema, its file, or a shape: ${shapes.map((s) => s.name).join(', ')}.`)
    return found
  }

  /** Deletes a temporary chat once its reply has wound down (a stopped one saves what it had). */
  private async forget(chatId: string): Promise<void> {
    const until = Date.now() + WIND_DOWN_MS
    while (this.deps.chats.isRunning(chatId) && Date.now() < until) await new Promise((r) => setTimeout(r, 100))
    await this.deps.store.deleteChat(chatId).catch(() => {})
  }
}
