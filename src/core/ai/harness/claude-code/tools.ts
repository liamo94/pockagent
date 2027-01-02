import { relative, isAbsolute } from 'node:path'
import { describeChatTool, FIND_CHATS_TOOL, READ_CHAT_TOOL } from '@shared/chat-tools'
import { describeSecretRequest, REQUEST_SECRET_TOOL } from '@shared/secret-request'
import { HAND_OFF_TOOL } from '@shared/hand-offs'

/**
 * Claude Code's own tools (9.12), as pockagent shows and allows them. Claude Code runs them; this
 * only says what each call does in a few words, what "Allow in this chat" covers, and which ones
 * bring in text from outside (9.19).
 */

type Input = Record<string, unknown>

const str = (value: unknown): string => (typeof value === 'string' ? value : '')

/** A path as short as it reads: inside the folder, from there. */
const shortPath = (path: string, folder: string): string => {
  if (!path || !isAbsolute(path)) return path
  const inside = relative(folder, path)
  return inside && !inside.startsWith('..') && !isAbsolute(inside) ? inside : path
}

/** One line of a command, cut short. */
const oneLine = (text: string, max = 80): string => {
  const line = text.trim().split('\n')[0]!
  return line.length > max || text.trim().includes('\n') ? `${line.slice(0, max)}…` : line
}

/** What a call does, for its row and card: "Edit src/app.ts", "Run `pnpm test`". */
export function describeClaudeTool(name: string, input: Input, folder: string): string {
  // Ours, through pockagent's own MCP server: the tools for your chats.
  const ours = describeChatTool(name, input)
  if (ours) return ours
  if (name === REQUEST_SECRET_TOOL) return describeSecretRequest(input)
  const path = shortPath(str(input.file_path) || str(input.notebook_path) || str(input.path), folder)
  switch (name) {
    case 'Bash':
      return `Run \`${oneLine(str(input.command))}\``
    case 'Read':
      return `Read ${path}`
    case 'Write':
      return `Write ${path}`
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return `Edit ${path}`
    case 'Glob':
      return `Find files matching ${str(input.pattern)}${path ? ` in ${path}` : ''}`
    case 'Grep':
      return `Search for ${oneLine(str(input.pattern), 50)}${path ? ` in ${path}` : ''}`
    case 'LS':
      return `List ${path || 'the folder'}`
    case 'WebFetch':
      return `Read ${str(input.url).replace(/^https?:\/\//, '')}`
    case 'WebSearch':
      return `Search the web for ${oneLine(str(input.query), 60)}`
    case 'Task':
    case 'Agent':
      return `Hand off: ${oneLine(str(input.description), 60)}`
    // Ours (hand_off), as its row reads in a chat on your keys.
    case HAND_OFF_TOOL:
      return `Hand off: ${oneLine(str(input.task), 60) || 'a task'}`
    case 'TodoWrite':
      return 'Update its to-do list'
    case 'AskUserQuestion': {
      const first = (input.questions as { question?: unknown }[] | undefined)?.[0]
      return `Ask you: ${oneLine(str(first?.question), 80)}`
    }
    case 'EnterPlanMode':
      return 'Plan first, changing nothing until you agree'
    case 'ExitPlanMode':
      return 'Its plan'
  }
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name)
  return mcp ? `Use ${mcp[2]} from ${mcp[1]}` : `Use ${name}`
}

/** What a command's output may be piped through and still count as the command: it only reads. */
const READING_TAIL = /(\s+2>&1)?(\s*\|\s*(head|tail|wc|grep|sort|uniq)(\s+[^|;&<>`$()\n]*)?)*\s*$/

/** A reader in that tail that writes after all: `sort -o file`, `uniq in out`. */
const WRITING_READER = /\|\s*(sort\b[^|]*\s(-o|--output)|uniq(\s+-\S+)*\s+(-|[^-\s|]\S*)\s+[^-\s|])/

/**
 * Programs that run another command they're given (`env make`, `xargs rm`, `timeout 5 node x`,
 * `bash -c "…"`): "Allow timeout in this chat" would allow anything after it.
 */
const RUNS_OTHERS = new Set([
  'sh',
  'bash',
  'zsh',
  'fish',
  'env',
  'xargs',
  'sudo',
  'doas',
  'nohup',
  'timeout',
  'time',
  'nice',
  'command',
  'exec',
  'eval',
  'watch',
  'caffeinate',
  'npx',
  'pnpx',
  'bunx',
  'uvx',
  'pipx',
])

/**
 * What "Allow in this chat" covers for a call: a command by its program (`Bash:git`), so allowing
 * `git status` doesn't allow `rm`; the rest, the whole tool. A command that chains others (`;`,
 * `&&`, a pipe into anything but a reader, `$(…)`, a redirect), or runs one through a program like
 * `env` or `xargs`, is only allowed as it's written: allowing `grep x; sed -i …` by `grep` would let
 * the next `grep x; rm …` through.
 */
export function claudeToolScope(name: string, input: Input): string | undefined {
  // A page, by its site (12.22), as fetch_page's: allowing one site doesn't allow them all.
  if (name === 'WebFetch') {
    try {
      return new URL(str(input.url)).hostname || undefined
    } catch {
      return undefined
    }
  }
  if (name !== 'Bash') return undefined
  const command = str(input.command).trim()
  const own = command.replace(READING_TAIL, '').replace(/^(\w+=\S*\s+)+/, '') // and FOO=bar before it
  if (/[;&|<>`$()\n]/.test(own) || WRITING_READER.test(command)) return command
  const program = own.split(/\s+/)[0]
  if (program && RUNS_OTHERS.has(program.split('/').at(-1)!)) return command
  return program || undefined
}

/**
 * A command whose output is someone else's words: GitHub's pull requests, issues, runs and the
 * like through `gh`, or a page through `curl` or `wget` (end-of-phase review of Phase 15). `git`
 * itself isn't: it reads your repo.
 */
const FETCHES = /(?:^|[\s;&|(`])(?:gh\s+(?:pr|issue|api|run|release|search|gist)|curl|wget)(?=\s|$)/

/**
 * Whether a call's result is text from outside: a page, a search, an MCP server's (9.19), or a
 * command that fetches one (Claude Code's `Bash`, Codex's `shell`).
 */
export const readsOutside = (name: string, input?: unknown): boolean =>
  ((name === 'Bash' || name === 'shell') && FETCHES.test(str((input as Input | undefined)?.command))) ||
  name === 'WebFetch' ||
  name === 'WebSearch' ||
  name === 'web_search' ||
  name.startsWith('mcp__') ||
  // Ours, shown by its own name: another chat's text may have come from a page.
  name === READ_CHAT_TOOL ||
  name === FIND_CHATS_TOOL
