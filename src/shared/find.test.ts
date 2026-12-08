import { describe, expect, it } from 'vitest'
import { findMatches, messagePieces, type TextPiece } from './find'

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

describe('messagePieces', () => {
  const reply = (...texts: string[]) =>
    messagePieces({ role: 'assistant', parts: texts.map((text) => ({ type: 'text', text })) })
  const count = (pieces: TextPiece[], query: string) => findMatches(pieces, query).length

  it('reads a reply as the text it shows, without the Markdown', () => {
    const pieces = reply('# Title\n\nSome **bold** and `code` and a [link](https://example.com).')
    expect(count(pieces, 'title')).toBe(1)
    expect(count(pieces, 'bold and code')).toBe(1)
    expect(count(pieces, 'a link.')).toBe(1)
    expect(count(pieces, '**')).toBe(0)
    expect(count(pieces, 'example.com')).toBe(0)
  })

  it('keeps blocks apart, as the page does', () => {
    const pieces = reply('one\n\ntwo\n\n- three\n- four\n\n| five | six |\n| - | - |\n| seven | eight |')
    expect(count(pieces, 'onetwo')).toBe(0)
    expect(count(pieces, 'threefour')).toBe(0)
    expect(count(pieces, 'fivesix')).toBe(0)
    expect(['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'].map((w) => count(pieces, w))).toEqual(
      Array(8).fill(1),
    )
  })

  it('reads code blocks and raw HTML as written, and leaves images out', () => {
    const pieces = reply('```ts\nconst a = 1\n```\n\n<b>bold</b>\n\n![a picture](x.png)')
    expect(count(pieces, 'const a = 1')).toBe(1)
    expect(count(pieces, '<b>')).toBe(1)
    expect(count(pieces, 'picture')).toBe(0)
  })

  it('leaves maths out, since KaTeX draws it, but keeps prices', () => {
    const pieces = reply('Where $x = 2$ and \\(y\\):\n\n$$\nx + y\n$$\n\nIt costs $5 and $10.')
    expect(count(pieces, 'x')).toBe(0)
    expect(count(pieces, 'where  and :')).toBe(1)
    expect(count(pieces, '$5 and $10')).toBe(1)
  })

  it('leaves Mermaid diagrams out, since they’re drawn', () => {
    const pieces = reply('Flow:\n\n```mermaid\ngraph TD\n  Start --> End\n```\n\nThe end.')
    expect(count(pieces, 'Start')).toBe(0)
    expect(count(pieces, 'end')).toBe(1)
  })

  it('leaves out HTML and SVG that start as previews, but reads a fragment’s code', () => {
    const pieces = reply('```html\n<html><body>Hello page</body></html>\n```\n\n```html\n<button>Save</button>\n```')
    expect(count(pieces, 'Hello page')).toBe(0)
    expect(count(pieces, 'Save')).toBe(1)
  })

  it('reads every text part of a reply, and skips its thinking', () => {
    const pieces = messagePieces({
      role: 'assistant',
      parts: [
        { type: 'reasoning', text: 'secret plan' },
        { type: 'text', text: 'first' },
        { type: 'text', text: 'second' },
      ],
    })
    expect(count(pieces, 'plan')).toBe(0)
    expect(count(pieces, 'first')).toBe(1)
    expect(count(pieces, 'firstsecond')).toBe(0)
  })

  it('reads your message as it renders, with its line breaks, and no summary', () => {
    const text = [{ type: 'text' as const, text: 'Is **this** bold?\nNext line' }]
    const pieces = messagePieces({ role: 'user', parts: text })
    expect(count(pieces, '**this**')).toBe(0)
    expect(count(pieces, 'this bold?\nNext')).toBe(1)
    expect(messagePieces({ role: 'summary', parts: text })).toEqual([])
  })
})
