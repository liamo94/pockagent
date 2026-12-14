import { isListed } from './recent-chats'
import type { Chat } from './types'

/** Archiving by itself (11.13) runs at most this often, the first time the window shows. */
export const AUTO_ARCHIVE_EVERY = 24 * 60 * 60 * 1000

/**
 * The chats to archive by themselves (11.13): in the list, not pinned, and without a message for
 * `after`. `busy` are the ones the window still has something for (on screen, a draft, a queued
 * message, a reply running), which stay.
 */
export function chatsToArchive(chats: Chat[], now: number, after: number, busy: Set<string>): Chat[] {
  return chats.filter((c) => isListed(c) && c.pinned === null && c.lastActiveAt < now - after && !busy.has(c.id))
}

/** The toast after: "Archived 12 chats with no message for 30 days." */
export function archivedMessage(count: number, days: number): string {
  return `Archived ${count} ${count === 1 ? 'chat' : 'chats'} with no message for ${days} days.`
}
