import type { CliRequest } from '@shared/cli'

/**
 * What `pockagent ask …` was given (10.8): the request, whether to print JSON and the files to
 * read for `-f`, or what's wrong.
 */
export type AskArgs =
  { request: Extract<CliRequest, { command: 'ask' }>; json: boolean; files: string[] } | { problem: string }

/** Options that take a value, by every name they go by, and what the value is. */
const VALUED: Record<string, { key: 'chat' | 'model' | 'file'; needs: string }> = {
  '--chat': { key: 'chat', needs: 'a chat’s ID or link' },
  '--model': { key: 'model', needs: 'provider/model (pockagent models lists them)' },
  '-m': { key: 'model', needs: 'provider/model (pockagent models lists them)' },
  '--file': { key: 'file', needs: 'a file' },
  '-f': { key: 'file', needs: 'a file' },
}

/**
 * Reads `pockagent ask`'s arguments. Words are the question; `--` ends the options, so a question
 * can say `--json` (CLI review). An option missing its value is a mistake, not part of the question,
 * as are options that pull different ways (a new chat's model for one carried on).
 */
export function parseAsk(args: string[]): AskArgs {
  const request: Extract<CliRequest, { command: 'ask' }> = { command: 'ask', text: '' }
  let json = false
  const words: string[] = []
  const files: string[] = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    if (arg === '--') {
      words.push(...args.slice(i + 1))
      break
    }
    const valued = VALUED[arg]
    if (valued) {
      const value = args[++i]
      if (!value || value.startsWith('-')) return { problem: `${arg} needs ${valued.needs}.` }
      if (valued.key === 'chat') request.chat = chatId(value)
      else if (valued.key === 'model') request.model = value
      else files.push(value)
    } else if (arg === '--json') json = true
    else if (arg === '-c' || arg === '--continue') request.continue = true
    else if (arg === '-t' || arg === '--temporary') request.temporary = true
    else if (/^-{1,2}[a-z]/i.test(arg)) return { problem: `there's no option ${arg}. Try pockagent --help.` }
    else words.push(arg)
  }
  const carriesOn = request.chat ? '--chat' : request.continue ? '-c' : null
  if (request.chat && request.continue) return { problem: '-c carries on the last chat, so it can’t go with --chat.' }
  // A carried-on chat keeps its own model; --model would be ignored there.
  if (carriesOn && request.model) return { problem: `--model starts a new chat, so it can’t go with ${carriesOn}.` }
  if (carriesOn && request.temporary)
    return { problem: `--temporary starts a new chat, so it can’t go with ${carriesOn}.` }
  request.text = words.join(' ')
  return { request, json, files }
}

/** A chat's ID, given as itself or as its pockagent://chat/… link. */
export const chatId = (value: string): string => value.replace(/^pockagent:\/\/chat\//, '')

/**
 * The first `max` bytes of what was piped in, cut where a character starts, so the last one isn't
 * half a character (CLI review). `cut` says whether anything was left out.
 */
export function pipedText(data: Uint8Array, max: number): { text: string; cut: boolean } {
  if (data.length <= max) return { text: new TextDecoder().decode(data), cut: false }
  let end = max
  // A byte of the form 10xxxxxx continues a character, so the cut moves back to where it began.
  while (end > 0 && (data[end]! & 0xc0) === 0x80) end--
  return { text: new TextDecoder().decode(data.subarray(0, end)), cut: true }
}
