import { isListed } from './recent-chats'
import type { Chat } from './types'

const HOUR = 60 * 60 * 1000

/**
 * How often archiving by itself (11.13) runs while the window shows: an eighth of the time set, so
 * a chat goes at most an eighth late (3 hours on 1 day), and never more than once a day.
 */
export const autoArchiveEvery = (after: number): number => Math.min(24 * HOUR, after / 8)

/** How often a window left showing checks whether it's time; autoArchiveEvery decides if it is. */
export const AUTO_ARCHIVE_LOOK = 10 * 60 * 1000

/**
 * The chats to archive by themselves (11.13): in the list, not bookmarked, and without a message for
 * `after`, counted from when one came back from Archived if that's later, so one you unarchive (or
 * Undo brings back) isn't archived again the next day. `busy` are the ones the window still has
 * something for (on screen, a draft, a queued message, a reply running), which stay.
 */
export function chatsToArchive(chats: Chat[], now: number, after: number, busy: Set<string>): Chat[] {
  return chats.filter(
    (c) =>
      isListed(c) &&
      c.pinned === null &&
      Math.max(c.lastActiveAt, c.unarchivedAt ?? 0) < now - after &&
      !busy.has(c.id),
  )
}

/** The toast after: "Moved 12 chats with no message for 3 days to Done." */
export function archivedMessage(count: number, days: number): string {
  const chats = `${count} ${count === 1 ? 'chat' : 'chats'}`
  return `Moved ${chats} with no message for ${days} ${days === 1 ? 'day' : 'days'} to Done.`
}
