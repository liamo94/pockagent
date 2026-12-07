import { describe, expect, it } from 'vitest'
import {
  chatsByUse,
  chatsToKeep,
  finishChatCycle,
  stepChatCycle,
  stepThrough,
  touchRecent,
  type ChatCycle,
} from './recent-chats'
import type { Chat } from './types'

const chat = (id: string, archived = false): Chat => ({ id, archivedAt: archived ? 1 : null }) as Chat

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
