import { describe, expect, it } from 'vitest'
import { inOrder, NO_SELECTION, selectRun, toggleChat } from './chat-selection'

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
