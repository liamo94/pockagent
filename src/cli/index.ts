import { fstatSync, readFileSync } from 'node:fs'
import { connect } from 'node:net'
import { basename, resolve } from 'node:path'
import { chatId, parseAsk, pipedText } from '@core/cli/args'
import type { CliFile, CliLine, CliRequest } from '@shared/cli'

/**
 * `pockagent`, the command-line tool (10.8). It's run by the app's own Node (ELECTRON_RUN_AS_NODE,
 * from the few lines of shell Settings installs), and asks the running app over its socket
 * (main/cli-server.ts), which holds the keys and the chats. Nothing here reads either.
 */

const HELP = `pockagent: ask pockagent from the terminal.

  pockagent ask "question"           Asks in a new chat; the reply prints as it's written.
  … | pockagent ask "question"       What's piped in goes with it, as a text file.
  pockagent ask -f FILE "…"          Attaches a file: an image, PDF, Office or text file. Again for more.
  pockagent ask -c "…"               Carries on the last chat you asked in from here.
  pockagent ask --chat ID "…"        Carries on a chat (⌘K → Copy link to chat gives its link).
  pockagent ask -m provider/model "…"
  pockagent ask -t "…"               A temporary chat: never saved, gone when the reply ends.
  pockagent ask --json "…"           One JSON object at the end: the text, the chat, tokens, cost.
  pockagent ask -- "…"               Everything after -- is the question, even --json.
  pockagent models [--json]          The models -m takes; * marks the default.
  pockagent open [ID]                Shows pockagent, or that chat.

The chat goes in your history. A tool that asks first waits for you in the app; ⌃C stops the reply.
In a terminal, what the reply is doing ("Thinking…") shows until it writes.
Exits 0 when the reply's done, 1 when it fails, 2 for a mistake in the command, 130 when stopped.`

/** The most that's read from what's piped in: about 2 MB of text. */
const MAX_PIPED = 2 * 1024 * 1024

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv
  if (!command || command === '--help' || command === '-h' || command === 'help') {
    process.stdout.write(`${HELP}\n`)
    return command ? 0 : 2
  }
  const socket = process.env.POCKAGENT_SOCKET
  if (!socket) return fail('pockagent: run this through the pockagent command Settings installs.')
  if (command === 'open') return send(socket, { command: 'open', ...(rest[0] && { chat: chatId(rest[0]) }) }, false)
  if (command === 'models') return send(socket, { command: 'models' }, rest.includes('--json'))
  if (command !== 'ask') return fail(`pockagent: there's no "${command}". Try pockagent --help.`, 2)

  const parsed = parseAsk(rest)
  if ('problem' in parsed) return fail(`pockagent: ${parsed.problem}`, 2)
  const { request, json } = parsed
  if (parsed.files.length) {
    const files = readFiles(parsed.files)
    if ('problem' in files) return fail(`pockagent: ${files.problem}`, 2)
    request.files = files.files
  }
  if (piped()) {
    const { text, cut } = pipedText(await readStdin(), MAX_PIPED)
    if (cut) process.stderr.write('pockagent: only the first 2 MB of what was piped in goes with it.\n')
    if (text.trim()) request.piped = text
  }
  if (!request.text.trim() && !request.piped && !request.files)
    return fail('pockagent: say what to ask, as in pockagent ask "…"', 2)
  return send(socket, request, json)
}

/** Sends the request and prints what comes back. Resolves to the exit code. */
function send(socket: string, request: CliRequest, json: boolean): Promise<number> {
  return new Promise((resolve) => {
    const connection = connect(socket)
    let read = ''
    let text = ''
    let chat: string | null = null
    const models: Extract<CliLine, { type: 'model' }>[] = []
    let ended = false
    const progress = new Progress(!json && !!process.stderr.isTTY, !!process.stdout.isTTY)
    const end = (code: number): void => {
      if (ended) return
      ended = true
      progress.clear()
      connection.end()
      resolve(code)
    }
    // ⌃C: closing our end stops the reply in the app.
    process.once('SIGINT', () => {
      process.stderr.write('\nStopped.\n')
      end(130)
    })
    connection.on('connect', () => connection.write(`${JSON.stringify(request)}\n`))
    connection.on('error', (error: NodeJS.ErrnoException) => {
      const off = error.code === 'ENOENT' || error.code === 'ECONNREFUSED'
      process.stderr.write(
        off
          ? 'pockagent isn’t running, or its command-line tool is off (Settings → General).\n'
          : `pockagent: ${error.message}\n`,
      )
      end(1)
    })
    connection.on('data', (chunk) => {
      read += chunk.toString('utf8')
      let at: number
      while ((at = read.indexOf('\n')) !== -1) {
        const line = JSON.parse(read.slice(0, at)) as CliLine
        read = read.slice(at + 1)
        if (line.type === 'chat') chat = line.id
        else if (line.type === 'text') {
          progress.clear()
          text += line.text
          if (!json) process.stdout.write(line.text)
        } else if (line.type === 'activity') progress.show(line.text, !text || text.endsWith('\n'))
        else if (line.type === 'model') models.push(line)
        else if (line.type === 'waiting') {
          progress.clear()
          process.stderr.write(`\nWaiting for you in pockagent: ${line.tool}…\n`)
        } else if (line.type === 'error') {
          progress.clear()
          if (!json && text && !text.endsWith('\n')) process.stdout.write('\n')
          process.stderr.write(`pockagent: ${line.message}\n`)
          end(1)
        } else if (line.type === 'stopped') {
          if (json) process.stdout.write(`${JSON.stringify({ chat, text, stopped: true })}\n`)
          else if (text && !text.endsWith('\n')) process.stdout.write('\n')
          progress.clear()
          process.stderr.write('Stopped in pockagent.\n')
          end(130)
        } else if (line.type === 'done') {
          progress.clear()
          if (request.command === 'models') printModels(models, json)
          else if (request.command === 'open') {
            // Nothing to print.
          } else if (json) process.stdout.write(`${JSON.stringify({ chat, text, usage: line.usage })}\n`)
          else if (text && !text.endsWith('\n')) process.stdout.write('\n')
          end(0)
        }
      }
    })
    connection.on('close', () => end(1))
  })
}

/**
 * What the reply is doing ("Thinking…", "Read package.json"), dimmed on one line of the terminal
 * until its text comes, then wiped (CLI review). Only in a terminal, and on the same screen as
 * the reply only at the start of a line, so it never draws over text.
 */
class Progress {
  private shown = false

  constructor(
    private on: boolean,
    private sameScreen: boolean,
  ) {}

  show(text: string, atLineStart: boolean): void {
    if (!this.on) return
    this.clear()
    if (!text || (this.sameScreen && !atLineStart)) return
    const width = process.stderr.columns || 80
    process.stderr.write(`\x1b[2m${text.length >= width ? `${text.slice(0, width - 2)}…` : text}\x1b[0m`)
    this.shown = true
  }

  clear(): void {
    if (!this.shown) return
    process.stderr.write('\r\x1b[2K')
    this.shown = false
  }
}

/** `pockagent models`: provider/model and its name, a column each, the default starred. */
function printModels(models: Extract<CliLine, { type: 'model' }>[], json: boolean): void {
  if (json) {
    process.stdout.write(`${JSON.stringify(models.map(({ id, name, isDefault }) => ({ id, name, isDefault })))}\n`)
    return
  }
  if (models.length === 0) {
    process.stderr.write('No models connected yet: add a key or connect one in pockagent’s Settings → Providers.\n')
    return
  }
  const width = Math.max(...models.map((m) => m.id.length))
  for (const m of models) process.stdout.write(`${m.isDefault ? '*' : ' '} ${m.id.padEnd(width)}  ${m.name}\n`)
}

/** The files given with -f, read from here, or which one couldn't be. */
function readFiles(paths: string[]): { files: CliFile[] } | { problem: string } {
  const files: CliFile[] = []
  for (const path of paths) {
    try {
      files.push({ name: basename(path), data: readFileSync(resolve(path)).toString('base64') })
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      const why =
        code === 'ENOENT' ? 'there’s no such file' : code === 'EISDIR' ? 'it’s a folder' : (error as Error).message
      return { problem: `couldn’t read ${path}: ${why}.` }
    }
  }
  return { files }
}

/**
 * Whether something's piped in: a shell's pipe (`git diff | pockagent ask …`) or a file (`< notes.md`).
 * Not a terminal, and not the socket a program that started us leaves open without writing to it
 * (Raycast, a script's child process), which would never end.
 */
function piped(): boolean {
  try {
    const stdin = fstatSync(0)
    return stdin.isFIFO() || stdin.isFile()
  } catch {
    return false
  }
}

/** What's piped in, up to a byte past the most that's sent, so pipedText can tell it was cut. */
function readStdin(): Promise<Uint8Array> {
  return new Promise((resolve) => {
    let size = 0
    const chunks: Buffer[] = []
    process.stdin.on('data', (chunk: Buffer) => {
      // Read to the end even past the most, so what writes to the pipe isn't left blocked.
      if (size > MAX_PIPED) return
      chunks.push(chunk)
      size += chunk.length
    })
    process.stdin.on('end', () => resolve(Buffer.concat(chunks)))
  })
}

function fail(message: string, code = 1): number {
  process.stderr.write(`${message}\n`)
  return code
}

// `pockagent ask … | head -1`: what reads the reply stopped, so stop quietly, which stops the reply.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE') process.exit(0)
  throw error
})

void main(process.argv.slice(2)).then((code) => process.exit(code))
