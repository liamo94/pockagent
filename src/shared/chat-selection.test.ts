import { describe, expect, it } from 'vitest'
import { highlightedRow, inOrder, NO_SELECTION, selectRun, stepRow, toggleChat } from './chat-selection'

const shown = ['a', 'b', 'c', 'd', 'e']

describe('picking several chats (11.8)', () => {
  it('⌘-click adds the chat on screen with the first, then adds or takes out', () => {
    const one = toggleChat(NO_SELECTION, shown, 'd', 'b')
    expect(one).toEqual({ ids: ['b', 'd'], anchor: 'd' })
    expect(toggleChat(one, shown, 'a', 'b').ids).toEqual(['a', 'b', 'd'])
    expect(toggleChat(one, shown, 'b', 'b').ids).toEqual(['d'])
    // The chat on screen isn't in the list (a search left it out): only the one clicked.
    expect(toggleChat(NO_SELECTION, shown, 'c', 'z').ids).toEqual(['c'])
  })

  it('⇧-click picks the run from the last ⌘-click, else from the chat on screen', () => {
    expect(selectRun(NO_SELECTION, shown, 'd', 'b')).toEqual({ ids: ['b', 'c', 'd'], anchor: 'b' })
    const anchored = toggleChat(NO_SELECTION, shown, 'e', null)
    expect(selectRun(anchored, shown, 'c', 'a').ids).toEqual(['c', 'd', 'e'])
    expect(selectRun(NO_SELECTION, shown, 'c', null).ids).toEqual(['c'])
  })

  it('keeps only what the list still shows, in its order', () => {
    expect(inOrder(['e', 'x', 'a'], shown)).toEqual(['a', 'e'])
  })
})

describe('↑ and ↓ in the small window\'s chat list', () => {
  const shown = ['a', 'b', 'c']

  it('start at the open chat, or a search\'s first result', () => {
    expect(highlightedRow(shown, null, false, 'b')).toBe('b')
    expect(highlightedRow(shown, null, true, 'b')).toBe('a')
    expect(highlightedRow(shown, null, false, 'gone')).toBe('a')
    expect(highlightedRow(shown, 'c', false, 'b')).toBe('c')
    // The row moved to went out of the list (a new search, a deleted chat).
    expect(highlightedRow(shown, 'x', false, 'b')).toBe('b')
    expect(highlightedRow([], null, false, null)).toBeNull()
  })

  it('move a row at a time and stop at the ends', () => {
    expect(stepRow(shown, 'a', 1)).toBe('b')
    expect(stepRow(shown, 'b', -1)).toBe('a')
    expect(stepRow(shown, 'c', 1)).toBe('c')
    expect(stepRow(shown, 'a', -1)).toBe('a')
    expect(stepRow(shown, null, 1)).toBe('a')
    expect(stepRow(shown, null, -1)).toBe('c')
    expect(stepRow([], null, 1)).toBeNull()
  })
})
