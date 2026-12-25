import { describe, expect, it } from 'vitest'
// @ts-expect-error: a plain .mjs script, without types
import { findPhrase } from '../../scripts/find-phrase.mjs'

// scripts/find-phrase.mjs: finds a phrase even where a line break splits it, for renames.
describe('findPhrase', () => {
  it('finds a phrase on one line', () => {
    expect(findPhrase('a\nPaste back here\n', 'Paste back')).toEqual([{ line: 2, text: 'Paste back', wrapped: false }])
  })

  it('finds one wrapped in prose, a block comment and a line comment', () => {
    const text = [
      'Set it to Paste',
      'back in Settings.',
      ' * The button says Paste',
      ' * back; then',
      '// Paste',
      '// back',
    ].join('\n')
    expect(findPhrase(text, 'Paste back').map((f: { line: number }) => f.line)).toEqual([1, 3, 5])
  })

  it('matches case only when asked', () => {
    expect(findPhrase('paste back', 'Paste back')).toEqual([])
    expect(findPhrase('paste back', 'Paste back', true)).toHaveLength(1)
  })

  it("doesn't join words with no space between them, or run past a comment's end", () => {
    expect(findPhrase('Pasteback', 'Paste back')).toEqual([])
    expect(findPhrase('Paste */back', 'Paste back')).toEqual([])
  })

  it("doesn't match inside a longer word", () => {
    expect(findPhrase('Switch branches', 'Switch branch')).toEqual([])
    expect(findPhrase('the Paste backend', 'Paste back')).toEqual([])
    expect(findPhrase('unPaste back', 'Paste back')).toEqual([])
    expect(findPhrase('(Paste back)', 'Paste back')).toHaveLength(1)
  })

  it('treats the phrase as text, not a pattern', () => {
    expect(findPhrase('Move window…', 'Move window…')).toHaveLength(1)
    expect(findPhrase('a+b c', 'a+b c')).toHaveLength(1)
  })
})
