import type { CliRequest } from '@shared/cli'

/** What `pockagent ask …` was given (10.8): the request, whether to print JSON, or what's wrong. */
export type AskArgs = { request: Extract<CliRequest, { command: 'ask' }>; json: boolean } | { problem: string }

/**
 * Reads `pockagent ask`'s arguments. Words are the question; `--` ends the options, so a question
 * can say `--json` (CLI review). An option missing its value is a mistake, not part of the question.
 */
export function parseAsk(args: string[]): AskArgs {
  const request: Extract<CliRequest, { command: 'ask' }> = { command: 'ask', text: '' }
  let json = false
  const words: string[] = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    if (arg === '--') {
      words.push(...args.slice(i + 1))
      break
    }
    if (arg === '--json') json = true
    else if (arg === '--chat' || arg === '--model') {
      const value = args[++i]
      if (!value || value.startsWith('--'))
        return { problem: `${arg} needs ${arg === '--chat' ? 'a chat’s ID or link' : 'provider/model'}.` }
      if (arg === '--chat') request.chat = chatId(value)
      else request.model = value
    } else words.push(arg)
  }
  // A carried-on chat keeps its own model; --model would be ignored there.
  if (request.chat && request.model) return { problem: '--model starts a new chat, so it can’t go with --chat.' }
  request.text = words.join(' ')
  return { request, json }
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
