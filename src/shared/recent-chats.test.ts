import { describe, expect, it } from 'vitest'
import { chatsByUse, stepThrough, touchRecent } from './recent-chats'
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
