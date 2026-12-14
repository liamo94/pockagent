import { fstatSync } from 'node:fs'
import { connect } from 'node:net'
import type { CliLine, CliRequest } from '@shared/cli'

/**
 * `pockagent`, the command-line tool (10.8). It's run by the app's own Node (ELECTRON_RUN_AS_NODE,
 * from the few lines of shell Settings installs), and asks the running app over its socket
 * (main/cli-server.ts), which holds the keys and the chats. Nothing here reads either.
 */

const HELP = `pockagent: ask pockagent from the terminal.

  pockagent ask "question"           Asks in a new chat; the reply prints as it's written.
  … | pockagent ask "question"       What's piped in goes with it, as a text file.
  pockagent ask --chat ID "…"        Carries on a chat (⌘K → Copy link to chat gives its link).
  pockagent ask --model provider/model "…"
  pockagent ask --json "…"           One JSON object at the end: the text, the chat, tokens, cost.
  pockagent open [ID]                Shows pockagent, or that chat.

The chat goes in your history. A tool that asks first waits for you in the app; ⌃C stops the reply.`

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
  if (command !== 'ask') return fail(`pockagent: there's no "${command}". Try pockagent --help.`, 2)

  const request: Extract<CliRequest, { command: 'ask' }> = { command: 'ask', text: '' }
  let json = false
  const words: string[] = []
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]!
    if (arg === '--json') json = true
    else if (arg === '--chat' && rest[i + 1]) request.chat = chatId(rest[++i]!)
    else if (arg === '--model' && rest[i + 1]) request.model = rest[++i]!
    else words.push(arg)
  }
  request.text = words.join(' ')
  if (piped()) {
    const text = await readStdin()
    if (text.trim()) request.piped = text
  }
  if (!request.text.trim() && !request.piped) return fail('pockagent: say what to ask, as in pockagent ask "…"', 2)
  return send(socket, request, json)
}

/** A chat's ID, given as itself or as its pockagent://chat/… link. */
const chatId = (value: string): string => value.replace(/^pockagent:\/\/chat\//, '')

/** Sends the request and prints what comes back. Resolves to the exit code. */
function send(socket: string, request: CliRequest, json: boolean): Promise<number> {
  return new Promise((resolve) => {
    const connection = connect(socket)
    let read = ''
    let text = ''
    let chat: string | null = null
    let ended = false
    const end = (code: number): void => {
      if (ended) return
      ended = true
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
          text += line.text
          if (!json) process.stdout.write(line.text)
        } else if (line.type === 'waiting') process.stderr.write(`\nWaiting for you in pockagent: ${line.tool}…\n`)
        else if (line.type === 'error') {
          if (!json && text && !text.endsWith('\n')) process.stdout.write('\n')
          process.stderr.write(`pockagent: ${line.message}\n`)
          end(1)
        } else if (line.type === 'done') {
          if (json) process.stdout.write(`${JSON.stringify({ chat, text, usage: line.usage })}\n`)
          else if (text && !text.endsWith('\n')) process.stdout.write('\n')
          end(0)
        }
      }
    })
    connection.on('close', () => end(1))
  })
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

function readStdin(): Promise<string> {
  return new Promise((resolve) => {
    let size = 0
    const chunks: Buffer[] = []
    process.stdin.on('data', (chunk: Buffer) => {
      if (size >= MAX_PIPED) return
      chunks.push(chunk)
      size += chunk.length
    })
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).subarray(0, MAX_PIPED).toString('utf8')))
  })
}

function fail(message: string, code = 1): number {
  process.stderr.write(`${message}\n`)
  return code
}

void main(process.argv.slice(2)).then((code) => process.exit(code))
