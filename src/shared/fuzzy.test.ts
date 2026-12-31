import { describe, expect, it } from 'vitest'
import { fuzzyScore, fuzzySort, matchesWords, startsWords, matchRanges } from './fuzzy'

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
    // Not across lines, which hold separate fields.
    expect(fuzzyScore('dark', 'Default\nreasoning\nthink')).toBeNull()
  })

  it('ranks the start of the text, then the start of a word, then the middle, then letters', () => {
    const scores = ['Settings', 'Open settings', 'Resettings', 'Search every tag'].map((t) => fuzzyScore('set', t))
    expect(scores).toEqual([10, 9, 8, 1])
  })

  it('forgives a typo in a longer word, below an exact match, and above letters in order', () => {
    expect(fuzzyScore('setings', 'Settings')).not.toBeNull()
    expect(fuzzyScore('regnerate', 'Regenerate reply')).not.toBeNull()
    // Short words stay exact, so "pin" doesn't find "pun".
    expect(fuzzyScore('pin', 'Pun')).toBeNull()
    expect(fuzzyScore('setings', 'Settings')!).toBeLessThan(fuzzyScore('settings', 'Settings')!)
    expect(fuzzyScore('archve', 'Archive chat')!).toBeGreaterThan(fuzzyScore('ac', 'Archive chat')!)
  })

  it('ignores accents', () => {
    expect(fuzzyScore('cafe', 'Café notes')).not.toBeNull()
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

  it('breaks ties by rank, then order', () => {
    const items = ['Archive chat', 'New chat', 'Chat info']
    const rank = (t: string): number => (t === 'New chat' ? 2 : 0)
    expect(fuzzySort(items, '', (t) => t, rank)).toEqual(['New chat', 'Archive chat', 'Chat info'])
    // A better match still wins.
    expect(fuzzySort(items, 'chat', (t) => t, rank)[0]).toBe('Chat info')
  })
})

describe('startsWords', () => {
  it('needs each word to start a word in the text, or be a typo of one', () => {
    expect(startsWords('comp ch', 'Compact chat')).toBe(true)
    expect(startsWords('compcat', 'Compact chat')).toBe(true)
    expect(startsWords('pact', 'Compact chat')).toBe(false)
    expect(startsWords('cop', 'Choose persona')).toBe(false)
    expect(startsWords('', 'Compact chat')).toBe(false)
  })
})

describe('matchRanges (12.19)', () => {
  it('marks each word where it matched', () => {
    expect(matchRanges('chat new', 'New chat')).toEqual([
      [0, 3],
      [4, 8],
    ])
  })

  it('marks letters picked in order', () => {
    expect(matchRanges('nwc', 'New chat')).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
    ])
  })

  it('marks nothing for nothing', () => {
    expect(matchRanges('', 'New chat')).toEqual([])
    expect(matchRanges('xyz', 'New chat')).toEqual([])
  })
})

describe('fuzzySort with a whole name', () => {
  it('puts a query that is a whole line (a name or an alias) above a word match (review of #638)', () => {
    const items = ['Actual text size\nreset zoom', 'Start over in a new chat\nclear context\nreset']
    expect(fuzzySort(items, 'reset', (t) => t)[0]).toMatch(/^Start over/)
    expect(fuzzySort(items, 'Reset  Zoom', (t) => t)[0]).toMatch(/^Actual/)
  })
})

describe('matchesWords', () => {
  it('matches words, inside words and typos, not letters picked across the text', () => {
    expect(matchesWords('large', 'Mistral: Mistral Large 4 mistralai/mistral-large-2512')).toBe(true)
    expect(matchesWords('son 5', 'Sonnet 5.5 claude-sonnet-5-5')).toBe(true)
    expect(matchesWords('sonet', 'Sonnet 5.5 claude-sonnet-5-5')).toBe(true)
    expect(matchesWords('liam', 'Mistral: Mistral Large 4 mistralai/mistral-large-2512')).toBe(false)
    expect(matchesWords('liam', 'Meta: Llama 4 Maverick meta-llama/llama-4-maverick')).toBe(false)
    expect(matchesWords('', 'Sonnet 5.5')).toBe(false)
  })
})
