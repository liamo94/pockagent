/**
 * Continue on… (8.8): hands a chat to another app to carry on in, as a summary or the whole chat,
 * in the chat's folder where the app takes one. Each app gets what it accepts: a link that opens
 * a new session with the handoff typed in (Claude, Codex, ChatGPT), or the handoff copied for you
 * to paste (T3 Code, a terminal). Nothing is sent until you press send there.
 */

import { TERMINAL_NAMES, type TerminalId } from './terminals'

export type HandoffAppId =
  'claude-code' | 'codex' | 'claude-ai' | 'chatgpt' | 't3-code' | 'terminal-claude' | 'terminal-codex'

export interface HandoffApp {
  id: HandoffAppId
  name: string
  /** It starts in a folder, so it gets the chat's. */
  takesFolder: boolean
  /** It can read a file, so the whole chat goes as one it's told to read rather than in the prompt. */
  readsFiles: boolean
  /** The command-line tool it runs in your terminal (shared/terminals.ts). */
  cli?: 'claude' | 'codex'
}

export const HANDOFF_APPS: HandoffApp[] = [
  { id: 'claude-code', name: 'Claude Code', takesFolder: true, readsFiles: true },
  { id: 'codex', name: 'Codex', takesFolder: true, readsFiles: true },
  { id: 'claude-ai', name: 'Claude', takesFolder: false, readsFiles: false },
  { id: 'chatgpt', name: 'ChatGPT', takesFolder: false, readsFiles: false },
  { id: 't3-code', name: 'T3 Code', takesFolder: false, readsFiles: false },
  { id: 'terminal-claude', name: 'claude in your terminal', takesFolder: true, readsFiles: true, cli: 'claude' },
  { id: 'terminal-codex', name: 'codex in your terminal', takesFolder: true, readsFiles: true, cli: 'codex' },
]

/** IDs from before you could pick a terminal, still in what you used last and ⌘K's picks. */
const RENAMED: Record<string, HandoffAppId> = { 'ghostty-claude': 'terminal-claude', 'ghostty-codex': 'terminal-codex' }

export const handoffApp = (id: string): HandoffApp | undefined => HANDOFF_APPS.find((a) => a.id === (RENAMED[id] ?? id))

/** What the app is called here: claude and codex by the terminal they open in, "claude in Ghostty". */
export const handoffName = (app: HandoffApp, terminal: TerminalId): string =>
  app.cli ? `${app.cli} in ${TERMINAL_NAMES[terminal]}` : app.name

/** An app Continue on… can use on this Mac, named as handoffName names it. */
export interface HandoffChoice {
  id: HandoffAppId
  name: string
}

/** The longest prompt Claude's and Codex's apps take in a link (Claude cuts at 30,000). */
const APP_PROMPT = 30_000
/** The longest link a website is sent, past which servers start refusing it. */
const WEB_URL = 8_000

/**
 * What the other app gets as its first message. `summary` is the summary model's (6.7), with
 * your last message after it, since that's where you left off; `whole` is the chat as Markdown;
 * `file` is where the whole chat was written, for an app that reads files.
 */
export function handoffPrompt(input: {
  title: string
  summary?: string
  lastMessage?: string | null
  whole?: string
  file?: string
}): string {
  const from = `I'm continuing a chat from pockagent, “${input.title}”.`
  if (input.file)
    return `${from} Read the whole conversation in ${input.file}, then pick up from my last message there.`
  if (input.whole)
    return `${from} Here it is in full, so you can pick up from my last message:\n\n${input.whole.trim()}`
  const last = input.lastMessage?.trim()
  return [
    `${from} Here's where it got to:`,
    input.summary?.trim() ?? '',
    last ? `My last message there was:\n\n${last}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
}

/**
 * The link that opens `app` with `prompt` typed in, in `folder` where it takes one, or null when
 * it has none or the prompt is too long for one (then it's copied instead). `desktop` says
 * Claude's app is installed, which takes a longer prompt than claude.ai does.
 */
export function handoffUrl(app: HandoffAppId, prompt: string, folder: string | null, desktop = false): string | null {
  const q = encodeURIComponent(prompt)
  const where = folder ? `&folder=${encodeURIComponent(folder)}` : ''
  switch (app) {
    case 'claude-code':
      // Claude's app refuses a prompt that starts like a slash command.
      return prompt.length <= APP_PROMPT && !prompt.startsWith('/') ? `claude://code/new?q=${q}${where}` : null
    case 'codex':
      return prompt.length <= APP_PROMPT
        ? `codex://new?prompt=${q}${folder ? `&path=${encodeURIComponent(folder)}` : ''}`
        : null
    case 'claude-ai':
      if (desktop) return prompt.length <= APP_PROMPT ? `claude://claude.ai/new?q=${q}` : null
      return fits(`https://claude.ai/new?q=${q}`)
    case 'chatgpt':
      return fits(`https://chatgpt.com/?q=${q}`)
    default:
      return null
  }
}

const fits = (url: string): string | null => (url.length <= WEB_URL ? url : null)

/** Where to go when the prompt didn't fit a link, so you can paste it: the app or site, empty. */
export function handoffFallback(app: HandoffAppId, folder: string | null, desktop = false): string | null {
  switch (app) {
    case 'claude-code':
      return `claude://code/new${folder ? `?folder=${encodeURIComponent(folder)}` : ''}`
    case 'codex':
      return folder ? `codex://new?path=${encodeURIComponent(folder)}` : 'codex://threads/new'
    case 'claude-ai':
      return desktop ? 'claude://claude.ai/new' : 'https://claude.ai/new'
    case 'chatgpt':
      return 'https://chatgpt.com/'
    case 't3-code':
      return 't3code://app'
    default:
      return null
  }
}
