import { describe, expect, it } from 'vitest'
import { findMatches, type TextPiece } from './find'

const piece = (text: string, block = 0): TextPiece => ({ text, block })

describe('findMatches', () => {
  it('finds every match in a piece, ignoring case', () => {
    expect(findMatches([piece('Cat, cat and CAT')], 'cat')).toEqual([
      { start: [0, 0], end: [0, 3] },
      { start: [0, 5], end: [0, 8] },
      { start: [0, 13], end: [0, 16] },
    ])
  })

  it('finds a match that runs across pieces in one block', () => {
    // "foo **bar**": the bold word is its own text node.
    expect(findMatches([piece('foo '), piece('bar'), piece(' baz')], 'o bar b')).toEqual([
      { start: [0, 2], end: [2, 2] },
    ])
  })

  it('ends a match at the end of a piece rather than the start of the next', () => {
    expect(findMatches([piece('foo'), piece('bar')], 'foo')).toEqual([{ start: [0, 0], end: [0, 3] }])
    expect(findMatches([piece('foo'), piece('bar')], 'bar')).toEqual([{ start: [1, 0], end: [1, 3] }])
  })

  it('does not run from one block into the next', () => {
    expect(findMatches([piece('the end', 0), piece('Start', 1)], 'endstart')).toEqual([])
    expect(findMatches([piece('a b', 0), piece('a b', 1)], 'b')).toEqual([
      { start: [0, 2], end: [0, 3] },
      { start: [1, 2], end: [1, 3] },
    ])
  })

  it('treats the query as plain text', () => {
    expect(findMatches([piece('1+1 (two)')], '+1 (')).toEqual([{ start: [0, 1], end: [0, 5] }])
    expect(findMatches([piece('anything')], '')).toEqual([])
  })
})
