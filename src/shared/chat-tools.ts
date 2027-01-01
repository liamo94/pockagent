import type { KeptStash } from './git'
import type { WorktreeSwitchFrom } from './types'

/**
 * The model's tools for your chats (core/ai/tools/chat-tools.ts): starting a chat from this one,
 * marking chats done, and finding and reading other chats. Their names, what a call says in a few
 * words, and what a call that changed something did, for its chip in the reply (with Undo).
 */

export const START_CHAT_TOOL = 'start_chat'
export const MARK_DONE_TOOL = 'mark_chat_done'
export const FIND_CHATS_TOOL = 'find_chats'
export const READ_CHAT_TOOL = 'read_chat'
/** Merge when green (15.6b): the chat's pull request merged by pockagent once its checks pass. */
export const MERGE_WHEN_GREEN_TOOL = 'merge_when_green'

/** Use a worktree (15.11): this chat onto a branch or pull request, in its own worktree. */
export const USE_WORKTREE_TOOL = 'use_worktree'
/** Read a pull request (15.11): its description, files and diff from GitHub, for a model on keys. */
export const READ_PULL_REQUEST_TOOL = 'read_pull_request'
/** Carry on when done: a new turn in this chat once a pull request's checks finish or minutes pass. */
export const CARRY_ON_TOOL = 'carry_on_when_done'

/**
 * The most of a chat read_chat hands over in full, and of a started chat's last message the wake-up
 * passes on (core/chats/carry-on.ts); past it, the start is kept and it says so.
 */
export const MAX_READ = 60_000

/** `text` cut to its first `max` characters, saying so: read_chat's cut. */
export function cutText(text: string, max: number, what: 'chat' | 'message'): string {
  if (text.length <= max) return text
  return `${text.slice(0, max)}\n\n[The ${what} goes on; this is its first ${max.toLocaleString('en')} characters.]`
}

export const CHAT_TOOLS = [
  START_CHAT_TOOL,
  MARK_DONE_TOOL,
  FIND_CHATS_TOOL,
  READ_CHAT_TOOL,
  MERGE_WHEN_GREEN_TOOL,
  USE_WORKTREE_TOOL,
  READ_PULL_REQUEST_TOOL,
  CARRY_ON_TOOL,
]

/**
 * What a use_worktree call did (15.11), for its chip: `switching` until the reply ends, then
 * `switched` (with Back), `not-switched` saying why, `replaced` by a later call in the same reply,
 * or `back` once Back put it where it was.
 */
export interface SwitchAction {
  action: 'switching' | 'switched' | 'not-switched' | 'replaced' | 'back'
  /** Where it goes, in words: "feature-x (#512)". */
  to: string
  /** The branch it lands on. */
  branch: string
  /** Where it was, in words: "pockagent/ab12cd34", or "the project folder". */
  fromWords?: string
  /** Why it didn't switch, or Back's note. */
  reason?: string
  /** Where it was, for Back: kept with the call once it switched. */
  from?: WorktreeSwitchFrom
  /** What the model is told, the first time. */
  note?: string
  /**
   * Changes the user stashed earlier on the branch it landed on (15.10b), in `folder`: the chip
   * offers them back (15.11 review).
   */
  kept?: KeptStash & { folder: string }
}

/** A use_worktree call's output as its action, or null for anything else (a failure's text). */
export function switchActionOf(output: unknown): SwitchAction | null {
  let value = output
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return null
    }
  }
  if (typeof value !== 'object' || value === null) return null
  const action = (value as Partial<SwitchAction>).action
  const known = ['switching', 'switched', 'not-switched', 'replaced', 'back']
  return typeof action === 'string' && known.includes(action) && typeof (value as SwitchAction).branch === 'string'
    ? (value as SwitchAction)
    : null
}

/** What a start_chat or mark_chat_done call did, as it tells the model. */
export interface ChatAction {
  action: 'started' | 'done' | 'not-done'
  chatId: string
  title: string
  /** The model a chat was started on, by name, when one was named for it. */
  model?: string
  /** A started chat's pockagent://chat/… link, for the model to name it with in its reply. */
  link?: string
  /** The branch a chat started on a branch or pull request works on (15.11). */
  branch?: string
  /** What the model is told about where it landed: a branch of its own, a fork's code. */
  note?: string
}

/**
 * The action a call's output says it took, or null for one that took none (find, read, a failure).
 * Our tools return it as an object; Claude Code hands it back as the JSON text the tool wrote.
 */
export function chatActionOf(output: unknown): ChatAction | null {
  let value = output
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return null
    }
  }
  if (typeof value !== 'object' || value === null) return null
  const { action, chatId, title } = value as Partial<ChatAction>
  if (action !== 'started' && action !== 'done' && action !== 'not-done') return null
  return typeof chatId === 'string' && typeof title === 'string' ? { action, chatId, title } : null
}

/**
 * One of these calls in a few words, for its row and its card: "Read “Trip to Lisbon”". `works` is
 * how a chat start_chat starts works in the folder, when its card knows: "with Full access".
 */
export function describeChatTool(name: string, input: Record<string, unknown>, works?: string): string | null {
  const text = (key: string): string => (typeof input[key] === 'string' ? (input[key] as string).trim() : '')
  switch (name) {
    case START_CHAT_TOOL: {
      // The model and how much it may do, when they're picked: the card asks about those.
      const on = typeof input.pr === 'number' ? `on #${input.pr}` : text('branch') && `on ${text('branch')}`
      const how = [
        text('model') && `in ${text('model')}`,
        on,
        works ?? (input.askFirst === true && 'asking first'),
        input.tellMeWhenDone === true && 'reporting back',
      ]
        .filter(Boolean)
        .join(', ')
      const said = text('title') ? `Start a chat: “${text('title')}”` : 'Start a chat from this one'
      return how ? `${said} (${how})` : said
    }
    case MARK_DONE_TOOL:
      return input.done === false ? 'Mark a chat not done' : 'Mark a chat done'
    case FIND_CHATS_TOOL:
      return text('query') ? `Find chats: “${text('query')}”` : 'List recent chats'
    case READ_CHAT_TOOL:
      return input.form === 'full' ? 'Read a chat in full' : 'Read a chat’s summary'
    case USE_WORKTREE_TOOL: {
      const target = typeof input.pr === 'number' ? `#${input.pr}` : text('branch')
      if (!target) return 'Use a worktree'
      return input.create === true ? `New branch ${target} in its own worktree` : `Go to ${target} in its own worktree`
    }
    case READ_PULL_REQUEST_TOOL: {
      const which = typeof input.pr === 'number' ? `#${input.pr}` : 'a pull request'
      return input.diff === false ? `Read ${which}` : `Read ${which} and its changes`
    }
    case MERGE_WHEN_GREEN_TOOL: {
      const which = typeof input.pr === 'number' ? `#${input.pr}` : 'the pull request'
      if (input.cancel === true) return `Stop merging ${which}`
      // The ones below it agreed to merge too, named on its card (group B review).
      const below = Array.isArray(input.withBelow) ? input.withBelow.filter((n) => typeof n === 'number') : []
      const all = [...below.map((n) => `#${n}`), which]
      return `Merge ${all.length === 1 ? all[0] : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`} when green`
    }
    case CARRY_ON_TOOL: {
      if (input.cancel === true) return 'Stop waiting'
      if (typeof input.minutes === 'number') return `Carry on in ${input.minutes} min`
      const which = typeof input.pr === 'number' ? `#${input.pr}’s` : 'the pull request’s'
      return `Carry on when ${which} checks finish`
    }
    default:
      return null
  }
}
