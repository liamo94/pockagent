/**
 * What a chat is doing, one state at a time. Main keeps it (core/chats/status-tracker.ts) and
 * pushes every change; the UI, the chat list and the menu bar icon only read it. A chat with no
 * status is idle with nothing new.
 */
export type ChatStatus =
  /**
   * A reply is on its way. `retry` while a failed model call waits to try again; `needsYou` while
   * a tool waits for your answer (9.1). `since`: when the chat became busy (12.19), which the
   * status tracker stamps, for the time it's been running. `activity`: what it's doing right now,
   * for the chat list's second line (Liam: "any other states … than the spinner?").
   */
  | { type: 'replying'; retry?: RetryNote; needsYou?: true; since?: number; activity?: Activity }
  /** Older messages are being summarised: before a reply, or on their own (Compact). */
  | { type: 'compacting'; since?: number }
  /** A reply finished while you weren't looking. */
  | { type: 'unread' }
  /**
   * A reply finished while you watched: shown for a few seconds, so you notice it's done. `at`:
   * when, so a dot drawn later fades on the same clock.
   */
  | { type: 'done'; at: number }
  /** A reply failed while you weren't looking. */
  | { type: 'error' }

/**
 * What a running reply is doing: thinking, writing its answer, or running a tool. `summary` is the
 * call in a few words, as its card says it ("Read example.com/docs"); `provider` marks the
 * provider's own web search (9.4). `waiting`: its turn ended with commands still running in the
 * background (`on`, what they're called), and it carries on when they finish; `messageId` is the
 * reply that waits (side by side has two), `subagent` when one of them is a subagent, which still
 * calls its model.
 */
export type Activity =
  | { type: 'thinking' }
  | { type: 'writing' }
  | { type: 'tool'; name: string; summary?: string; provider?: true }
  | { type: 'waiting'; on: string; messageId: string; subagent?: true }

/**
 * What a reply waits for, from what it left running in the background (commands or subagents):
 * "“Run tests”", its command line when it has no name, "2 background tasks".
 */
export function waitingOn(tasks: { description: string; command?: string }[]): string {
  if (tasks.length !== 1) return `${tasks.length} background tasks`
  const name = (tasks[0]!.description || tasks[0]!.command || '').trim()
  if (!name) return 'a background task'
  return `“${name.length > 60 ? `${name.slice(0, 59)}…` : name}”`
}

/** Shown under a reply while it waits to retry, e.g. "Rate limited. Retrying in 4s". */
export interface RetryNote {
  reason: string
  /** When the next try starts, in ms since the epoch. */
  at: number
  attempt: number
}

/** How long a reply you watched finish shows its green dot (Liam: "briefly appear for n seconds"). */
export const DONE_MS = 4000

/** Whether something is running in the chat, so sending, editing and Compact wait. */
export const isBusy = (
  status: ChatStatus | null | undefined,
): status is Extract<ChatStatus, { type: 'replying' | 'compacting' }> =>
  status?.type === 'replying' || status?.type === 'compacting'

/** Whether a tool in the chat is waiting for your answer (9.1). */
export const needsYou = (status: ChatStatus | null | undefined): boolean =>
  status?.type === 'replying' && !!status.needsYou

/**
 * A running reply whose turn ended with commands still running in the background: it waits for
 * them, so it shows as Waiting (an hourglass), not busy, though it's still running underneath.
 */
export const waitsInBackground = (status: ChatStatus | null | undefined): boolean =>
  status?.type === 'replying' && status.activity?.type === 'waiting'

/** A few words for menus and tooltips. */
export const STATUS_LABELS: Record<ChatStatus['type'], string> = {
  replying: 'Replying…',
  compacting: 'Summarising…',
  unread: 'New reply',
  done: 'Finished',
  error: 'Failed',
}

type ToolActivity = Extract<Activity, { type: 'tool' }>
const toolName = (tool: ToolActivity): string => tool.name.replaceAll('_', ' ')

/** A tool call in a few words: its card's summary, else its name. */
const toolWords = (tool: ToolActivity): string =>
  tool.summary ?? (tool.provider ? 'Searching the web' : `Using ${toolName(tool)}`)

/**
 * A status in a few words, for the chat list, ⌘K and the menu bar: what a running reply is doing
 * ("Thinking…", "Read package.json"), "Needs you: Run rm -rf dist" (or "allow look up"), or a
 * wait to retry. Given `now`, the wait says its seconds left, for a label that ticks; without it,
 * just "Retrying…", for one drawn once (a tooltip, the menu bar's menu).
 */
export function statusLabel(status: ChatStatus, now?: number): string {
  if (status.type !== 'replying') return STATUS_LABELS[status.type]
  const { activity, retry } = status
  if (status.needsYou) {
    if (activity?.type !== 'tool') return 'Needs you'
    return `Needs you: ${activity.summary ?? `allow ${toolName(activity)}`}`
  }
  if (retry) {
    const seconds = now === undefined ? 0 : Math.ceil((retry.at - now) / 1000)
    return seconds > 0 ? `${retry.reason}. Retrying in ${seconds}s` : `${retry.reason}. Retrying…`
  }
  if (activity?.type === 'thinking') return 'Thinking…'
  if (activity?.type === 'writing') return 'Writing…'
  if (activity?.type === 'waiting') return `Waiting for ${activity.on} to finish…`
  if (activity) return toolWords(activity)
  return STATUS_LABELS.replying
}
