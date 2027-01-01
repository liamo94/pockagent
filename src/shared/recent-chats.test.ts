import { describe, expect, it } from 'vitest'
import {
  chatsByUse,
  chatsToKeep,
  finishChatCycle,
  bookmarkedChats,
  bookmarksFirst,
  moveBookmark,
  sidebarOrder,
  stepChatCycle,
  stepDown,
  stepThrough,
  touchRecent,
  type ChatCycle,
} from './recent-chats'
import type { Chat } from './types'

const chat = (id: string, archived = false, pinned: number | null = null): Chat =>
  ({ id, archivedAt: archived ? 1 : null, pinned }) as Chat

describe('touchRecent', () => {
  it('moves the chat to the front without repeating it', () => {
    expect(touchRecent(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c'])
    expect(touchRecent(['a'], 'z')).toEqual(['z', 'a'])
  })
})

describe('chatsByUse', () => {
  const chats = [chat('a'), chat('b'), chat('c'), chat('d'), chat('old', true)]

  it('puts chats opened this session first, then the rest newest first', () => {
    expect(chatsByUse(chats, ['c', 'a'])).toEqual(['c', 'a', 'b', 'd'])
  })

  it('falls back to the sidebar order before anything is opened', () => {
    expect(chatsByUse(chats, [])).toEqual(['a', 'b', 'c', 'd'])
  })

  it('leaves out archived and deleted chats', () => {
    expect(chatsByUse(chats, ['old', 'gone', 'b'])).toEqual(['b', 'a', 'c', 'd'])
  })

  it('goes through the rest newest first, bookmarked or not', () => {
    expect(chatsByUse([chat('a'), chat('b'), chat('c', false, 0)], ['b'])).toEqual(['b', 'a', 'c'])
  })
})

describe('sidebarOrder, bookmarkedChats and bookmarksFirst', () => {
  const chats = [chat('a'), chat('b', false, 2), chat('c'), chat('d', false, 0), chat('e', true, 1)]

  it('keeps the sidebar newest first, bookmarked chats among the rest', () => {
    expect(sidebarOrder(chats).map((c) => c.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('lists bookmarked chats in their order, leaving out done ones', () => {
    expect(bookmarkedChats(chats).map((c) => c.id)).toEqual(['d', 'b'])
  })

  it('keeps a snoozed bookmark, so the others keep their numbers, but not in the list', () => {
    const snoozed = [...chats, { ...chat('f', false, 1), snoozedUntil: 5_000 }]
    expect(bookmarkedChats(snoozed).map((c) => c.id)).toEqual(['d', 'f', 'b'])
    expect(bookmarksFirst(snoozed).map((c) => c.id)).toEqual(['d', 'f', 'b', 'a', 'c'])
    expect(sidebarOrder(snoozed).map((c) => c.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('puts bookmarked chats first, then the rest as they come', () => {
    expect(bookmarksFirst(chats).map((c) => c.id)).toEqual(['d', 'b', 'a', 'c'])
  })
})

describe('stepDown', () => {
  it('stops at either end', () => {
    expect(stepDown(['a', 'b'], 'a', -1)).toBeNull()
    expect(stepDown(['a', 'b'], 'a', 1)).toBe('b')
    expect(stepDown(['a', 'b'], 'b', 1)).toBeNull()
    expect(stepDown([], null, 1)).toBeNull()
  })
})

describe('moveBookmark', () => {
  const ids = ['a', 'b', 'c', 'd']

  it('moves a chat before or after another', () => {
    expect(moveBookmark(ids, 'd', 'b', false)).toEqual(['a', 'd', 'b', 'c'])
    expect(moveBookmark(ids, 'a', 'c', true)).toEqual(['b', 'c', 'a', 'd'])
    expect(moveBookmark(ids, 'b', 'a', false)).toEqual(['b', 'a', 'c', 'd'])
    expect(moveBookmark(ids, 'c', 'd', true)).toEqual(['a', 'b', 'd', 'c'])
  })

  it('leaves the order alone for itself or a chat not in it', () => {
    expect(moveBookmark(ids, 'b', 'b', true)).toBe(ids)
    expect(moveBookmark(ids, 'z', 'b', true)).toBe(ids)
    expect(moveBookmark(ids, 'b', 'z', true)).toBe(ids)
  })
})

describe('stepThrough', () => {
  const order = ['a', 'b', 'c']

  it('goes forward and back, wrapping round', () => {
    expect(stepThrough(order, 'a', 1)).toBe('b')
    expect(stepThrough(order, 'c', 1)).toBe('a')
    expect(stepThrough(order, 'a', -1)).toBe('c')
  })

  it('starts at either end from a chat that is not in the order', () => {
    expect(stepThrough(order, null, 1)).toBe('a')
    expect(stepThrough(order, 'archived', -1)).toBe('c')
  })

  it('has nowhere to go with only the open chat, or none', () => {
    expect(stepThrough(['a'], 'a', 1)).toBeNull()
    expect(stepThrough([], null, 1)).toBeNull()
  })
})

describe('a ⌃Tab cycle', () => {
  const chats = [chat('a'), chat('b'), chat('c')]
  /** Presses ⌃Tab (1) or ⌃⇧Tab (-1) while holding ⌃, then lets go. Returns the chat it stopped on and the new recent list. */
  const hold = (recent: string[], from: string, steps: (1 | -1)[]): [string, string[]] => {
    let cycle: ChatCycle | null = null
    let current = from
    for (const step of steps) {
      const next: { cycle: ChatCycle; chatId: string } = stepChatCycle(cycle, chats, recent, current, step)!
      cycle = next.cycle
      current = next.chatId
    }
    return [current, finishChatCycle(cycle!, current)]
  }

  it('flips to the chat you had open before', () => {
    expect(hold(['a', 'b', 'c'], 'a', [1])).toEqual(['b', ['b', 'a', 'c']])
  })

  it('goes further back while you hold ⌃, and only counts the chat you stop on', () => {
    expect(hold(['a', 'b', 'c'], 'a', [1, 1])).toEqual(['c', ['c', 'a', 'b']])
    expect(hold(['a', 'b', 'c'], 'a', [1, 1, -1])).toEqual(['b', ['b', 'a', 'c']])
  })

  it('has nowhere to go with one chat', () => {
    expect(stepChatCycle(null, [chat('a')], ['a'], 'a', 1)).toBeNull()
  })
})

describe('chatsToKeep', () => {
  it('keeps the open chat and the last five opened before it', () => {
    const recent = ['open', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
    expect(chatsToKeep(['h', 'g', 'f', 'e', 'd', 'c', 'b', 'open'], recent, [])).toEqual([
      'f',
      'e',
      'd',
      'c',
      'b',
      'open',
    ])
  })

  it('keeps a chat that is still needed however long ago it was opened', () => {
    expect(chatsToKeep(['a', 'old', 'quick'], ['a'], ['old', null, 'quick', undefined], 0)).toEqual([
      'a',
      'old',
      'quick',
    ])
  })
})
