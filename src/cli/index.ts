import { existsSync, fstatSync, readFileSync } from 'node:fs'
import { connect } from 'node:net'
import { basename, resolve } from 'node:path'
import { chatId, parseAsk, pipedText } from '@core/cli/args'
import { completionLines, foundText, PLAIN, TERMINAL } from '@core/cli/listing'
import type { CliAnswer, CliFile, CliLine, CliRequest } from '@shared/cli'
import { parseReply } from '@shared/structured'
import { TerminalApprovals } from './approvals'
import { chat } from './chat'
import { completion } from './completion'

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
  pockagent ask --here "…"           A chat linked to this folder, to read and change its files.
  pockagent ask --folder DIR "…"     The same, for another folder.
  pockagent ask --schema S "…"       The reply as JSON fitting S: a JSON Schema, a .json file of one,
                                     or a shape by name (Event, Contact, Reminder, a saved prompt's).
  pockagent ask -p NAME "…"          Runs a saved prompt, your words in it as selected text would be.
  pockagent ask --json "…"           One JSON object at the end: the text, the chat, tokens, cost.
  pockagent ask -- "…"               Everything after -- is the question, even --json.
  pockagent chat                     Talks back and forth in one chat, until ⌃D or /exit. Takes
                                     ask's options; /new starts again, /open shows it in the app.
  pockagent search [words]           Finds chats by what's in them; with no words, the latest.
  pockagent show [ID]                Prints a chat as Markdown; with no ID, the last one from here.
  pockagent models [--json]          The models -m takes; * marks the default.
  pockagent prompts                  Your saved prompts, for -p.
  pockagent open [ID]                Shows pockagent, or that chat.
  pockagent completion zsh           Tab completion for zsh. Put this in ~/.zshrc:
                                       eval "$(pockagent completion zsh)"

The chat goes in your history. When a tool asks first, the terminal asks you: y once, a always in
this chat, n no (or say why). ⌃C stops the reply. In a terminal, what the reply is doing
("Thinking…") shows until it writes.
Exits 0 when the reply's done, 1 when it fails (or doesn't fit --schema), 2 for a mistake in the
command, 130 when stopped.`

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
  const json = rest.includes('--json')
  // Lists as zsh's completion reads them (completion.ts).
  const complete = rest.includes('--complete')
  const plain = rest.filter((a) => a !== '--json' && a !== '--complete')
  if (command === 'completion') return completion(plain[0])
  if (command === 'open') return send(socket, { command: 'open', ...(plain[0] && { chat: chatId(plain[0]) }) })
  if (command === 'models') return send(socket, { command: 'models' }, { json, complete })
  if (command === 'prompts') return send(socket, { command: 'prompts' }, { json, complete })
  if (command === 'search') return send(socket, { command: 'search', query: plain.join(' ') }, { json })
  if (command === 'show')
    return send(socket, { command: 'show', ...(plain[0] && { chat: chatId(plain[0]) }) }, { json })
  if (command !== 'ask' && command !== 'chat')
    return fail(`pockagent: there's no "${command}". Try pockagent --help.`, 2)

  const parsed = parseAsk(rest)
  if ('problem' in parsed) return fail(`pockagent: ${parsed.problem}`, 2)
  const { request } = parsed
  if (parsed.files.length) {
    const files = readFiles(parsed.files)
    if ('problem' in files) return fail(`pockagent: ${files.problem}`, 2)
    request.files = files.files
  }
  if (parsed.schema) {
    const schema = schemaOf(parsed.schema)
    if ('problem' in schema) return fail(`pockagent: ${schema.problem}`, 2)
    request.schema = schema.schema
  }
  // The app's folder isn't this one: it goes as a whole path.
  if (request.folder) request.folder = resolve(request.folder)
  if (piped()) {
    const { text, cut } = pipedText(await readStdin(), MAX_PIPED)
    if (cut) process.stderr.write('pockagent: only the first 2 MB of what was piped in goes with it.\n')
    if (text.trim()) request.piped = text
  }
  if (command === 'chat') {
    if (parsed.json || parsed.schema) return fail('pockagent: chat is for talking; use ask for --json or --schema.', 2)
    return chat(socket, request, send)
  }
  if (!request.text.trim() && !request.piped && !request.files && !request.prompt)
    return fail('pockagent: say what to ask, as in pockagent ask "…"', 2)
  return send(socket, request, { json: parsed.json })
}

/**
 * Sends the request and prints what comes back. Resolves to the exit code. A reply that's JSON
 * fitting a shape (`--schema`, or a saved prompt's), as the chat line says, prints whole at the
 * end, not as it's written.
 */
export function send(
  socket: string,
  request: CliRequest,
  {
    json = false,
    complete = false,
    onChat,
  }: { json?: boolean; complete?: boolean; onChat?: (chatId: string) => void } = {},
): Promise<number> {
  return new Promise((resolve) => {
    const connection = connect(socket)
    let read = ''
    let text = ''
    let chat: string | null = null
    let shaped = false
    const listed: CliLine[] = []
    let ended = false
    const progress = new Progress(!json && !!process.stderr.isTTY, !!process.stdout.isTTY)
    const end = (code: number): void => {
      if (ended) return
      ended = true
      process.off('SIGINT', interrupt)
      progress.clear()
      approvals.close()
      connection.end()
      resolve(code)
    }
    // ⌃C: closing our end stops the reply in the app.
    const interrupt = (): void => {
      process.stderr.write('\nStopped.\n')
      end(130)
    }
    process.once('SIGINT', interrupt)
    const approvals = new TerminalApprovals(
      (toolCallId, answer) => {
        const message: CliAnswer = { type: 'answer', toolCallId, answer }
        connection.write(`${JSON.stringify(message)}\n`)
      },
      interrupt,
      () => {
        progress.clear()
        if (text && !text.endsWith('\n') && !shaped && !json) process.stdout.write('\n')
      },
    )
    // Decoded as a stream, so a character split between two chunks prints whole (CLI review).
    connection.setEncoding('utf8')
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
    let streams = !json
    connection.on('data', (chunk: string) => {
      read += chunk
      let at: number
      while ((at = read.indexOf('\n')) !== -1) {
        const line = JSON.parse(read.slice(0, at)) as CliLine
        read = read.slice(at + 1)
        if (line.type === 'chat') {
          chat = line.id
          onChat?.(line.id)
          shaped = !!line.shaped
          streams = !json && !shaped
        } else if (line.type === 'text') {
          text += line.text
          if (streams) {
            progress.clear()
            process.stdout.write(line.text)
          } else progress.show('Writing…', true)
        } else if (line.type === 'activity') progress.show(line.text, !streams || !text || text.endsWith('\n'))
        else if (line.type === 'model' || line.type === 'saved-prompt' || line.type === 'found') listed.push(line)
        else if (line.type === 'waiting') approvals.waiting(line)
        else if (line.type === 'settled') approvals.settled(line.toolCallId)
        else if (line.type === 'error') {
          progress.clear()
          if (streams && text && !text.endsWith('\n')) process.stdout.write('\n')
          process.stderr.write(`pockagent: ${line.message}\n`)
          end(1)
        } else if (line.type === 'stopped') {
          progress.clear()
          if (json) process.stdout.write(`${JSON.stringify({ chat, text, stopped: true })}\n`)
          else if (streams && text && !text.endsWith('\n')) process.stdout.write('\n')
          process.stderr.write('Stopped in pockagent.\n')
          end(130)
        } else if (line.type === 'done') {
          progress.clear()
          let code = 0
          if (request.command === 'models' || request.command === 'prompts') printList(listed, json, complete)
          else if (request.command === 'search') printFound(listed, json)
          else if (request.command === 'show') {
            if (json) process.stdout.write(`${JSON.stringify({ chat, markdown: text })}\n`)
            else process.stdout.write(text.endsWith('\n') ? '' : '\n')
          } else if (request.command === 'ask')
            code = printReply({ chat, text, usage: line.usage, fits: line.fits }, { json, shaped })
          end(code)
        }
      }
    })
    connection.on('close', () => end(1))
  })
}

/**
 * The finished reply: as JSON with --json; a shaped one as its JSON, pretty, or its text and why
 * when it isn't JSON or doesn't fit; else just the line's end, since the text streamed. The exit code.
 */
function printReply(
  reply: { chat: string | null; text: string; usage: unknown; fits?: boolean },
  { json, shaped }: { json: boolean; shaped: boolean },
): number {
  const value = shaped ? parseReply(reply.text) : undefined
  if (json) {
    const { chat, text, usage, fits } = reply
    process.stdout.write(`${JSON.stringify({ chat, text, usage, ...(shaped && { value: value ?? null, fits }) })}\n`)
    return shaped && (value === undefined || fits === false) ? 1 : 0
  }
  if (!shaped) {
    if (reply.text && !reply.text.endsWith('\n')) process.stdout.write('\n')
    return 0
  }
  if (value === undefined) {
    process.stdout.write(reply.text.endsWith('\n') || !reply.text ? reply.text : `${reply.text}\n`)
    process.stderr.write('pockagent: the reply isn’t JSON.\n')
    return 1
  }
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`)
  if (reply.fits !== false) return 0
  process.stderr.write('pockagent: the reply doesn’t fit the schema.\n')
  return 1
}

/**
 * `--schema`'s value: JSON as typed (it starts with a brace), a file of it, or a shape's name for
 * the app to find.
 */
function schemaOf(
  value: string,
): { schema: NonNullable<Extract<CliRequest, { command: 'ask' }>['schema']> } | { problem: string } {
  if (value.trim().startsWith('{')) return { schema: { text: value, name: 'Schema' } }
  const path = resolve(value)
  if (existsSync(path)) {
    try {
      return { schema: { text: readFileSync(path, 'utf8'), name: basename(path).replace(/\.json$/i, '') } }
    } catch (error) {
      return { problem: `couldn’t read ${value}: ${(error as Error).message}` }
    }
  }
  return { schema: { shape: value } }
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

/**
 * `pockagent models`: provider/model and its name, a column each, the default starred.
 * `pockagent prompts`: each saved prompt's name, marked when its reply has a shape.
 */
function printList(lines: CliLine[], json: boolean, complete: boolean): void {
  const models = lines.filter((l) => l.type === 'model')
  const prompts = lines.filter((l) => l.type === 'saved-prompt')
  if (complete) {
    const text = completionLines(lines)
    if (text) process.stdout.write(`${text}\n`)
  } else if (json) {
    const list = models.length
      ? models.map(({ id, name, isDefault }) => ({ id, name, isDefault }))
      : prompts.map(({ name, shaped }) => ({ name, shaped }))
    process.stdout.write(`${JSON.stringify(list)}\n`)
  } else if (models.length) {
    const width = Math.max(...models.map((m) => m.id.length))
    for (const m of models) process.stdout.write(`${m.isDefault ? '*' : ' '} ${m.id.padEnd(width)}  ${m.name}\n`)
  } else if (prompts.length) {
    for (const p of prompts) process.stdout.write(`${p.name}${p.shaped ? '  (answers as JSON)' : ''}\n`)
  } else {
    process.stderr.write('Nothing here yet: add one in pockagent’s Settings.\n')
  }
}

/** `pockagent search`: the chats found, or that none were. */
function printFound(lines: CliLine[], json: boolean): void {
  const found = lines.filter((l) => l.type === 'found')
  if (json) {
    const list = found.map(({ id, title, snippet, lastActiveAt, done }) => ({
      id,
      title,
      match: snippet?.replace(/\[\[|\]\]/g, '') ?? null,
      lastActiveAt: new Date(lastActiveAt).toISOString(),
      done,
    }))
    process.stdout.write(`${JSON.stringify(list)}\n`)
  } else if (found.length) {
    process.stdout.write(`${foundText(found, Date.now(), process.stdout.isTTY ? TERMINAL : PLAIN)}\n`)
  } else {
    process.stderr.write('No chats found.\n')
  }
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
