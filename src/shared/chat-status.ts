/**
 * What a chat is doing, one state at a time. Main keeps it (core/chats/status-tracker.ts) and
 * pushes every change; the UI, the chat list and the menu bar icon only read it. A chat with no
 * status is idle with nothing new.
 */
export type ChatStatus =
  /**
   * A reply is on its way. `retry` while a failed model call waits to try again; `needsYou` while
   * a tool waits for your answer (9.1). `since`: when the chat became busy (12.19), which the
   * status tracker stamps, for the time it's been running.
   */
  | { type: 'replying'; retry?: RetryNote; needsYou?: true; since?: number }
  /** Older messages are being summarised: before a reply, or on their own (Compact). */
  | { type: 'compacting'; since?: number }
  /** A reply finished while you weren't looking. */
  | { type: 'unread' }
  /** A reply finished while you watched: shown for a few seconds, so you notice it's done. */
  | { type: 'done' }
  /** A reply failed while you weren't looking. */
  | { type: 'error' }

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

/** A few words for menus and tooltips. */
export const STATUS_LABELS: Record<ChatStatus['type'], string> = {
  replying: 'Replying…',
  compacting: 'Summarising…',
  unread: 'New reply',
  done: 'Finished',
  error: 'Failed',
}

/** A status in a few words: "Needs you" while a tool waits for your answer. */
export const statusLabel = (status: ChatStatus): string => (needsYou(status) ? 'Needs you' : STATUS_LABELS[status.type])
