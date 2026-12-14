import { describe, expect, it } from 'vitest'
import { chatCreated, NO_HISTORY, stepHistory, visit, type ChatHistory } from './chat-history'

const all = (): boolean => true
const through = (...stops: (string | null)[]): ChatHistory =>
  stops.slice(1).reduce((h, to, i) => visit(h, stops[i]!, to), NO_HISTORY)

describe('chat history (11.9)', () => {
  it('starts from the chat on screen and goes back and forward', () => {
    const h = through('a', 'b', 'c')
    expect(h.stops).toEqual(['a', 'b', 'c'])
    const back = stepHistory(h, -1, all)!
    expect(back.chatId).toBe('b')
    expect(stepHistory(back.history, -1, all)!.chatId).toBe('a')
    expect(stepHistory(back.history, 1, all)!.chatId).toBe('c')
    expect(stepHistory(h, 1, all)).toBeNull()
  })

  it('drops what you went back past when you open another chat', () => {
    const back = stepHistory(through('a', 'b', 'c'), -1, all)!.history
    expect(visit(back, 'b', 'd').stops).toEqual(['a', 'b', 'd'])
  })

  it('leaves it alone when the chat is the one on screen', () => {
    expect(visit(through('a', 'b'), 'b', 'b').stops).toEqual(['a', 'b'])
  })

  it('counts a run of ⌃Tab or ⌥⌘ arrows as one stop, where you stopped', () => {
    let h = through('a', 'b')
    h = visit(h, 'b', 'c', true)
    h = visit(h, 'c', 'd', true)
    h = visit(h, 'd', 'e', true)
    expect(h.stops).toEqual(['a', 'b', 'e'])
    // An ordinary open after starts a new stop, as does the next run.
    h = visit(h, 'e', 'f')
    h = visit(h, 'f', 'g', true)
    expect(h.stops).toEqual(['a', 'b', 'e', 'f', 'g'])
    // A run back to where it started adds nothing.
    const returned = visit(visit(through('a', 'b'), 'b', 'c', true), 'c', 'b', true)
    expect(returned.stops).toEqual(['a', 'b'])
    expect(visit(returned, 'b', 'd', true).stops).toEqual(['a', 'b', 'd'])
  })

  it('passes over deleted chats, and keeps a new chat as a stop', () => {
    const h = through('a', null, 'gone', 'b')
    const exists = (id: string): boolean => id !== 'gone'
    const back = stepHistory(h, -1, exists)!
    expect(back.chatId).toBeNull()
    expect(stepHistory(back.history, -1, exists)!.chatId).toBe('a')
  })

  it('makes a new chat’s stop its chat once you send', () => {
    const h = chatCreated(through('a', null), 'n')
    expect(h.stops).toEqual(['a', 'n'])
    expect(chatCreated(h, 'z')).toBe(h)
  })

  it('keeps the last 100 stops', () => {
    const ids = Array.from({ length: 150 }, (_, i) => `c${i}`)
    const h = through(...ids)
    expect(h.stops).toHaveLength(100)
    expect(h.stops[0]).toBe('c50')
    expect(h.at).toBe(99)
  })
})
