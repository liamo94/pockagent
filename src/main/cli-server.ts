import { execFile } from 'node:child_process'
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server, type Socket } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { CliRequests } from '@core/cli/cli-requests'
import { homedir } from 'node:os'
import { onPathIn, pathLine, profileFor, withPathLine } from '@core/cli/path'
import type { CliAnswer, CliLine, CliRequest } from '@shared/cli'

const run = promisify(execFile)

/**
 * The command-line tool (10.8): while Settings → General → Command-line tool is on, a socket only
 * your user account can open, and a `pockagent` command in ~/.local/bin that talks to it. Each
 * connection is one request, answered by core/cli/cli-requests.ts. Turned off, the socket and the
 * command go.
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
      requests: Pick<CliRequests, 'handle'>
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

  /** One request, then lines back until it's done (core/cli/cli-requests.ts answers it). */
  private async serve(connection: Socket): Promise<void> {
    const write = (line: CliLine): void => {
      if (!connection.destroyed) connection.write(`${JSON.stringify(line)}\n`)
    }
    const finish = (line?: CliLine): void => {
      if (line) write(line)
      connection.end()
    }
    const lines = new LineReader(connection)
    let request: CliRequest
    try {
      request = JSON.parse(await lines.first) as CliRequest
    } catch {
      return finish({ type: 'error', message: 'The command line sent something pockagent couldn’t read.' })
    }
    try {
      await this.deps.requests.handle(request, {
        write,
        finish,
        onClose: (listener) => connection.once('close', listener),
        // What the terminal sends after: your answer to a tool that waits. A garbled line is ignored.
        onMessage: (listener) =>
          lines.onRest((line) => {
            try {
              listener(JSON.parse(line) as CliAnswer)
            } catch {
              // Not one to act on.
            }
          }),
      })
    } catch (error) {
      finish({ type: 'error', message: (error as Error).message })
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
        // Its name, for what it prints about itself (its zsh completion).
        `POCKAGENT_NAME=${quote(this.deps.install.name)} POCKAGENT_SOCKET=${quote(this.deps.socket)} ELECTRON_RUN_AS_NODE=1 exec ${quote(node)} ${quote(script)} "$@"`,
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
   * Add to PATH (CLI review): the line that puts the command's folder on PATH, at the end of the
   * profile your shell reads at login, once. `file` is where, as ~/…; for a shell it doesn't
   * know, nothing's written and it's null: the line is for you to add.
   */
  async addToPath(): Promise<{ file: string | null; line: string }> {
    const home = homedir()
    const line = pathLine(this.deps.install.dir, home)
    const file = profileFor(process.env.SHELL || '/bin/zsh', home)
    if (!file) return { file, line }
    const profile = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return ''
      throw error
    })
    const added = withPathLine(profile, line)
    if (added !== null) await writeFile(file, added)
    return { file: `~${file.slice(home.length)}`, line }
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

/**
 * The last chat the command line used, for `-c`, kept in a file of its own in the data folder: an
 * ID, not what's in the chat.
 */
export function lastCliChat(file: string): {
  get: () => Promise<string | null>
  set: (chatId: string) => Promise<void>
} {
  return {
    get: async () => {
      const kept = await readFile(file, 'utf8').catch(() => null)
      try {
        const chat = kept && (JSON.parse(kept) as { lastChat?: unknown }).lastChat
        return typeof chat === 'string' ? chat : null
      } catch {
        return null
      }
    },
    set: (chatId) => writeFile(file, JSON.stringify({ lastChat: chatId }), { mode: 0o600 }),
  }
}

/** The line that marks the command as pockagent's own. */
const MARK = '# pockagent’s command-line tool (10.8).'

/**
 * The connection's lines: the first (the request), then each after it (answers), which wait for a
 * listener if one comes before it's set.
 */
class LineReader {
  readonly first: Promise<string>
  private read = ''
  private gotFirst = false
  private rest: string[] = []
  private listener: ((line: string) => void) | null = null

  constructor(connection: Socket) {
    // Decoded as a stream, so a character split between two chunks comes whole (CLI review).
    connection.setEncoding('utf8')
    this.first = new Promise((resolve, reject) => {
      connection.on('data', (chunk: string) => {
        this.read += chunk
        let end: number
        while ((end = this.read.indexOf('\n')) !== -1) {
          const line = this.read.slice(0, end)
          this.read = this.read.slice(end + 1)
          if (!this.gotFirst) {
            this.gotFirst = true
            resolve(line)
          } else if (this.listener) this.listener(line)
          else this.rest.push(line)
        }
      })
      connection.once('end', () => reject(new Error('closed')))
      connection.once('error', reject)
    })
    // Read only through `first`; a rejection there is answered by serve.
    this.first.catch(() => {})
  }

  onRest(listener: (line: string) => void): void {
    this.listener = listener
    for (const line of this.rest.splice(0)) listener(line)
  }
}
