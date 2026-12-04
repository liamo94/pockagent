import { describe, expect, it } from 'vitest'
import { fuzzyScore, fuzzySort } from './fuzzy'

describe('fuzzyScore', () => {
  it('matches words in any order', () => {
    expect(fuzzyScore('chat new', 'New chat')).not.toBeNull()
    expect(fuzzyScore('new  chat', 'New chat')).not.toBeNull()
  })

  it('matches letters in order that start at a word', () => {
    expect(fuzzyScore('nwc', 'New chat')).not.toBeNull()
    expect(fuzzyScore('cs', 'Copy summary of chat')).not.toBeNull()
    // "set" is in "Paste last reply" as letters, but not starting at a word.
    expect(fuzzyScore('set', 'Paste last reply')).toBeNull()
    expect(fuzzyScore('xyz', 'New chat')).toBeNull()
  })

  it('ranks the start of the text, then the start of a word, then the middle, then letters', () => {
    const scores = ['Settings', 'Open settings', 'Resettings', 'Search every tag'].map((t) => fuzzyScore('set', t))
    expect(scores).toEqual([4, 3, 2, 1])
  })

  it('scores an empty query 0', () => {
    expect(fuzzyScore('  ', 'New chat')).toBe(0)
  })
})

describe('fuzzySort', () => {
  it('drops what doesn’t match, puts the best first, and keeps ties in order', () => {
    const items = ['Archive chat', 'New chat', 'Chat info', 'Settings']
    expect(fuzzySort(items, 'chat', (t) => t)).toEqual(['Chat info', 'Archive chat', 'New chat'])
    expect(fuzzySort(items, '', (t) => t)).toEqual(items)
  })
})
