import { execFile } from 'node:child_process'
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server, type Socket } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { onPathIn } from '@core/cli/path'
import { ReplyLines } from '@core/cli/reply-lines'
import type { ChatService } from '@core/chats/chat-service'
import type { QuickChats } from '@core/chats/quick-chats'
import type { ProviderRegistry } from '@core/ai/models/registry'
import type { ChatStore } from '@core/storage/chat-store'
import type { CliLine, CliRequest } from '@shared/cli'
import { sameModel } from '@shared/model-ref'
import type { AppEvent } from '@shared/types'
import { checkAttachments } from './attachments'

const run = promisify(execFile)

/**
 * The command-line tool (10.8): while Settings → General → Command-line tool is on, a socket only
 * your user account can open, and a `pockagent` command in ~/.local/bin that talks to it. `ask`
 * sends your words (and what was piped in) in a new chat or one you name, as if you'd typed them,
 * and streams the reply back; a tool that asks waits for you in the app. Closing the terminal's end
 * (⌃C) stops the reply. `open` shows a chat. Turned off, the socket and the command go.
 */
export class CommandLine {
  private server: Server | null = null
  /** On or off, as last asked: Settings sends every change, and only a change of this acts. */
  private wanted = false
  /** Starts and stops one after another, so two quick changes can't start two servers. */
  private applying: Promise<void> = Promise.resolve()

  constructor(
    private deps: {
      socket: string
      /**
       * Where the command goes and its name, and what runs it: the app's own Node and the tool's
       * script. A dev build's is `pockagent-dev`, so it never replaces the installed app's.
       */
      install: { dir: string; name: string; node: string; script: string }
      chats: ChatService
      quick: QuickChats
      store: ChatStore
      providers: Pick<ProviderRegistry, 'models'>
      /** Every event the app sends its window, as it's sent. */
      subscribe: (listener: (event: AppEvent) => void) => () => void
      openChat: (chatId: string | null) => void
    },
  ) {}

  /** Where the command is, once installed. */
  get command(): string {
    return join(this.deps.install.dir, this.deps.install.name)
  }

  /** Turns it on or off. A failure is reported once, and tried again only when it's turned on again. */
  apply(on: boolean): Promise<void> {
    if (on === this.wanted) return this.applying
    this.wanted = on
    const next = this.applying.then(() => (on ? this.start() : this.stop()))
    this.applying = next.catch(() => {})
    return next
  }

  /** Turned off: no socket, and no command. */
  async stop(): Promise<void> {
    await this.close()
    await this.uninstall()
  }

  /** Quitting: the socket goes; the command stays, and says the app isn't running. */
  async close(): Promise<void> {
    const server = this.server
    this.server = null
    server?.close()
    await rm(this.deps.socket, { force: true }).catch(() => {})
  }

  private async start(): Promise<void> {
    // A socket left by a copy that quit without closing it would refuse the new one.
    await rm(this.deps.socket, { force: true })
    const server = createServer((connection) => void this.serve(connection))
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(this.deps.socket, () => resolve())
    })
    await chmod(this.deps.socket, 0o600)
    this.server = server
    try {
      await this.installCommand()
    } catch (error) {
      // Nothing would reach a socket with no command, so it closes too.
      await this.close()
      throw error
    }
  }

  /** One request, then lines back until it's done. */
  private async serve(connection: Socket): Promise<void> {
    const write = (line: CliLine): void => {
      if (!connection.destroyed) connection.write(`${JSON.stringify(line)}\n`)
    }
    const finish = (line?: CliLine): void => {
      if (line) write(line)
      connection.end()
    }
    let request: CliRequest
    try {
      request = JSON.parse(await firstLine(connection)) as CliRequest
    } catch {
      return finish({ type: 'error', message: 'The command line sent something pockagent couldn’t read.' })
    }
    try {
      if (request.command === 'open') {
        this.deps.openChat(request.chat ?? null)
        return finish({ type: 'done', usage: null })
      }
      if (request.command === 'ask') return await this.ask(request, write, finish, connection)
      finish({ type: 'error', message: 'pockagent doesn’t know that command.' })
    } catch (error) {
      finish({ type: 'error', message: (error as Error).message })
    }
  }

  private async ask(
    request: Extract<CliRequest, { command: 'ask' }>,
    write: (line: CliLine) => void,
    finish: (line?: CliLine) => void,
    connection: Socket,
  ): Promise<void> {
    const { chats, quick, store, providers } = this.deps
    // ⌃C in the terminal closes its end: from now on, as Stop would (CLI review: not only once sent).
    let closed = false
    let stop = (): void => {}
    connection.once('close', () => {
      closed = true
      stop()
    })
    const text = request.text.trim()
    if (!text && !request.piped) return finish({ type: 'error', message: 'Say what to ask.' })
    const piped = request.piped
      ? [
          {
            kind: 'text' as const,
            name: 'Piped in.txt',
            mediaType: 'text/plain',
            data: new TextEncoder().encode(request.piped),
          },
        ]
      : []
    // As anything attached from the window is checked (its size), before a chat is made for it.
    checkAttachments(piped)
    let chatId = request.chat
    if (chatId) {
      if (!(await store.getChat(chatId))) return finish({ type: 'error', message: `There’s no chat ${chatId}.` })
      // Checked before following it, or the reply already running would be printed as this one's.
      if (chats.isRunning(chatId))
        return finish({ type: 'error', message: 'That chat is still replying. Wait for it, or stop it first.' })
    } else {
      let model = null
      if (request.model) {
        const [providerId, ...rest] = request.model.split('/')
        const wanted = { providerId: providerId!, modelId: rest.join('/') }
        const found = (await providers.models()).find((m) => sameModel(m, wanted))
        if (!found) return finish({ type: 'error', message: `There’s no model ${request.model} connected.` })
        model = { providerId: found.providerId, modelId: found.modelId }
      }
      if (closed) return
      chatId = await quick.forCommandLine(model, await store.listPersonas())
    }
    if (closed) return
    write({ type: 'chat', id: chatId })
    const reply = new ReplyLines(chatId, Date.now())
    const unsubscribe = this.deps.subscribe((event) => {
      for (const line of reply.read(event)) {
        if (line.type === 'done' || line.type === 'error' || line.type === 'stopped') {
          stop = () => {}
          unsubscribe()
          return finish(line)
        }
        write(line)
      }
    })
    const id = chatId
    stop = () => {
      unsubscribe()
      chats.stop(id)
    }
    try {
      await chats.send(chatId, text || 'Here’s what I piped in.', piped)
    } catch (error) {
      // Not sent, so a reply running there isn't this one's to stop.
      stop = unsubscribe
      throw error
    }
  }

  /** `pockagent`, a few lines of shell that run the tool with the app's own Node, so nothing else is needed. */
  private async installCommand(): Promise<void> {
    const { dir, node, script } = this.deps.install
    // Never over one of your own (end-of-phase review): only a missing one, or pockagent's.
    const existing = await readFile(this.command, 'utf8').catch(() => null)
    if (existing !== null && !existing.includes(MARK))
      throw new Error(`${this.command} is already there and isn’t pockagent’s, so it was left alone.`)
    const quote = (value: string): string => `'${value.replace(/'/g, `'\\''`)}'`
    await mkdir(dir, { recursive: true })
    await writeFile(
      this.command,
      [
        '#!/bin/sh',
        `${MARK} It asks the running app, which holds your keys and chats.`,
        '# Settings → General → Command-line tool installed it; turning that off removes it.',
        `POCKAGENT_SOCKET=${quote(this.deps.socket)} ELECTRON_RUN_AS_NODE=1 exec ${quote(node)} ${quote(script)} "$@"`,
        '',
      ].join('\n'),
      { mode: 0o755 },
    )
  }

  /** Removes `pockagent`, if it's the one pockagent put there. */
  private async uninstall(): Promise<void> {
    const current = await readFile(this.command, 'utf8').catch(() => '')
    if (current.includes(MARK)) await rm(this.command, { force: true })
  }

  /**
   * Whether the folder `pockagent` is in is on your shell's PATH, as a new terminal has it. A login
   * shell first; then an interactive one too, since zsh reads ~/.zshrc, where PATH is often set,
   * only then (CLI review). An interactive shell can print its own lines, so PATH follows a marker.
   */
  async onPath(): Promise<boolean> {
    const shell = process.env.SHELL || '/bin/zsh'
    for (const flags of ['-lc', '-ilc']) {
      try {
        const { stdout } = await run(shell, [flags, `printf '\\n${PATH_MARK}%s' "$PATH"`], { timeout: 5000 })
        if (onPathIn(stdout.slice(stdout.lastIndexOf(PATH_MARK) + PATH_MARK.length), this.deps.install.dir)) return true
      } catch {
        // A shell that fails or hangs says nothing: try the next.
      }
    }
    return false
  }
}

const PATH_MARK = 'pockagent-path:'

/** The line that marks the command as pockagent's own. */
const MARK = '# pockagent’s command-line tool (10.8).'

/** The first line the connection sends. */
function firstLine(connection: Socket): Promise<string> {
  return new Promise((resolve, reject) => {
    let read = ''
    const onData = (chunk: Buffer): void => {
      read += chunk.toString('utf8')
      const end = read.indexOf('\n')
      if (end === -1) return
      connection.off('data', onData)
      resolve(read.slice(0, end))
    }
    connection.on('data', onData)
    connection.once('end', () => reject(new Error('closed')))
    connection.once('error', reject)
  })
}
