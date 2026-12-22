import { createInterface } from 'node:readline'
import { chatCommand } from '@core/cli/args'
import type { CliRequest } from '@shared/cli'

type Ask = Extract<CliRequest, { command: 'ask' }>
type Send = (
  socket: string,
  request: CliRequest,
  options?: { json?: boolean; onChat?: (chatId: string) => void },
) => Promise<number>

const HELP = `/new starts a new chat · /open shows this one in pockagent · /exit or ⌃D leaves · ⌃C stops a reply`

/**
 * `pockagent chat` (CLI review): back and forth in the terminal, each line you type a message in
 * one chat, its reply printed as it's written. The options are `ask`'s, for the first message
 * (the model, a folder, files, a temporary chat, a saved prompt); the rest carry on that chat. A
 * temporary chat is kept until you leave, then forgotten. ⌃C stops a reply and stays; at the
 * prompt it clears what you've typed.
 */
export async function chat(socket: string, first: Ask, send: Send): Promise<number> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    process.stderr.write('pockagent: chat needs a terminal. Use pockagent ask from a script.\n')
    return 2
  }
  const dim = (text: string): string => `\x1b[2m${text}\x1b[22m`
  process.stderr.write(`${dim(HELP)}\n\n`)
  const history: string[] = []
  let chatId: string | null = null
  let temporary = false
  // What came with the command (`pockagent chat -f notes.md "summarise"`) is the first message.
  let typed: string | null = first.text.trim() || first.prompt ? first.text : null
  for (;;) {
    typed ??= await line(history)
    const said = typed
    typed = null
    if (said === null) break
    const command = chatCommand(said)
    if (command === 'exit') break
    if (command === 'help') {
      process.stderr.write(`${dim(HELP)}\n`)
      continue
    }
    if (command === 'new') {
      if (chatId && temporary) await send(socket, { command: 'forget', chat: chatId })
      chatId = null
      process.stderr.write(`${dim('A new chat starts with your next message.')}\n`)
      continue
    }
    if (command === 'open') {
      if (chatId) await send(socket, { command: 'open', chat: chatId })
      else process.stderr.write(`${dim('Nothing to open yet: say something first.')}\n`)
      continue
    }
    if (!said.trim()) continue
    const request: Ask = chatId
      ? { command: 'ask', text: said, chat: chatId }
      : // The first message makes the chat, with every option; a temporary one stays until you leave.
        { ...first, text: said, ...(first.temporary && { keep: true }) }
    await send(socket, request, {
      onChat: (id) => {
        if (!chatId) temporary = !!first.temporary
        chatId = id
      },
    })
    // A blank line between a reply and your next message.
    process.stdout.write('\n')
  }
  if (chatId && temporary) await send(socket, { command: 'forget', chat: chatId })
  return 0
}

/**
 * One line from you, with ↑ for what you said before. Null for ⌃D. ⌃C clears the line, or on an
 * empty one says how to leave. The prompt closes while a reply prints, so ⌃C then reaches it.
 */
function line(history: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    const prompt = createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
      history: [...history],
      historySize: 200,
      removeHistoryDuplicates: true,
    })
    let answered = false
    prompt.on('SIGINT', () => {
      if (prompt.line) {
        // Clears what's been typed, as a shell's ⌃C does.
        prompt.write(null, { ctrl: true, name: 'u' })
        return
      }
      process.stdout.write(`\n\x1b[2m(⌃D or /exit to leave)\x1b[22m\n`)
      prompt.prompt()
    })
    prompt.on('line', (said) => {
      answered = true
      if (said.trim()) history.unshift(said)
      prompt.close()
      resolve(said)
    })
    prompt.on('close', () => {
      if (answered) return
      process.stdout.write('\n')
      resolve(null)
    })
    prompt.setPrompt('› ')
    prompt.prompt()
  })
}
