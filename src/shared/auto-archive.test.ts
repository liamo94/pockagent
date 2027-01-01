import { describe, expect, it } from 'vitest'
import { archivedMessage, autoArchiveEvery, chatsToArchive } from './auto-archive'
import type { Chat } from './types'

const day = 24 * 60 * 60 * 1000
const now = 100 * day
const chat = (id: string, daysAgo: number, more: Partial<Chat> = {}): Chat =>
  ({ id, lastActiveAt: now - daysAgo * day, archivedAt: null, unarchivedAt: null, pinned: null, ...more }) as Chat

describe('archiving by itself (11.13)', () => {
  it('archives chats in the list with no message for that long', () => {
    const chats = [chat('old', 31), chat('new', 29), chat('archived', 40, { archivedAt: 1 })]
    expect(chatsToArchive(chats, now, 30 * day, new Set()).map((c) => c.id)).toEqual(['old'])
  })

  it('leaves pinned, temporary and snoozed chats, and ones the window still has something for', () => {
    const chats = [
      chat('pinned', 40, { pinned: 0 }),
      chat('temporary', 40, { temporary: true }),
      chat('snoozed', 40, { snoozedUntil: now + day }),
      chat('draft', 40),
      chat('old', 40),
    ]
    expect(chatsToArchive(chats, now, 30 * day, new Set(['draft'])).map((c) => c.id)).toEqual(['old'])
  })

  it('counts from when a chat came back from Archived', () => {
    const chats = [
      chat('unarchived', 40, { unarchivedAt: now - 2 * day }),
      chat('long back', 40, { unarchivedAt: now - 31 * day }),
    ]
    expect(chatsToArchive(chats, now, 30 * day, new Set()).map((c) => c.id)).toEqual(['long back'])
  })

  it('says how many went', () => {
    expect(archivedMessage(1, 7)).toBe('Moved 1 chat with no message for 7 days to Done.')
    expect(archivedMessage(12, 3)).toBe('Moved 12 chats with no message for 3 days to Done.')
    expect(archivedMessage(2, 1)).toBe('Moved 2 chats with no message for 1 day to Done.')
  })

  it('looks more often the shorter the time, at most once a day', () => {
    expect(autoArchiveEvery(day)).toBe(3 * 60 * 60 * 1000)
    expect(autoArchiveEvery(3 * day)).toBe(9 * 60 * 60 * 1000)
    expect(autoArchiveEvery(7 * day)).toBe(21 * 60 * 60 * 1000)
    expect(autoArchiveEvery(30 * day)).toBe(day)
  })
})
