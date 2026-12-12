import { describe, expect, it } from 'vitest'
import { fitRange, linkedLines, numberedLines, pastedLines, rangeLabel, rangeText, pathAndLines } from './linked-lines'

describe('pathAndLines', () => {
  it('splits a path from the line or range after it', () => {
    expect(pathAndLines('src/app.ts:30')).toEqual({ path: 'src/app.ts', range: { from: 30, to: 30 } })
    expect(pathAndLines('src/app.ts:30-40')).toEqual({ path: 'src/app.ts', range: { from: 30, to: 40 } })
    // Backwards is the same range.
    expect(pathAndLines('a.ts:40-30')).toEqual({ path: 'a.ts', range: { from: 30, to: 40 } })
    expect(pathAndLines('~/x/a.ts:1')?.path).toBe('~/x/a.ts')
  })

  it('leaves a plain path, line 0 and a column alone', () => {
    expect(pathAndLines('src/app.ts')).toBeNull()
    expect(pathAndLines('src/app.ts:0')).toBeNull()
    expect(pathAndLines('src/app.ts:30:4')).toEqual({ path: 'src/app.ts:30', range: { from: 4, to: 4 } })
  })
})

describe('numberedLines', () => {
  it('numbers each line, lined up, from the file’s own line numbers', () => {
    const lines = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`)
    expect(numberedLines(lines, { from: 9, to: 11 })).toBe(' 9 | line 9\n10 | line 10\n11 | line 11')
    expect(numberedLines(lines, { from: 3, to: 3 })).toBe('3 | line 3')
  })
})

describe('fitRange', () => {
  it('stops at the end of the file, and says why a range doesn’t fit', () => {
    expect(fitRange({ from: 5, to: 99 }, 10, 'a.ts')).toEqual({ from: 5, to: 10 })
    expect(fitRange({ from: 11, to: 12 }, 10, 'a.ts')).toEqual({ error: 'a.ts has 10 lines.' })
    expect(fitRange({ from: 1, to: 2001 }, 5000, 'a.ts')).toEqual({
      error: 'Link up to 2,000 lines, or attach the whole file.',
    })
  })
})

describe('rangeText, rangeLabel and linkedLines', () => {
  it('writes and reads a range', () => {
    expect(rangeText({ from: 3, to: 3 })).toBe('3')
    expect(rangeText({ from: 3, to: 9 })).toBe('3-9')
    expect(rangeLabel({ from: 3, to: 3 })).toBe('Line 3')
    expect(rangeLabel({ from: 3, to: 9 })).toBe('Lines 3–9')
    expect(linkedLines('src/core/app.ts:3-9')).toEqual({ file: 'app.ts', range: { from: 3, to: 9 } })
    expect(linkedLines('notes.txt')).toBeNull()
  })
})

describe('pastedLines', () => {
  it('recognises a path with lines pasted on its own', () => {
    expect(pastedLines('src/app.ts:30-40')).toBe('src/app.ts:30-40')
    expect(pastedLines(' /Users/me/app/x.py:12\n')).toBe('/Users/me/app/x.py:12')
    expect(pastedLines('Makefile.am:3')).toBe('Makefile.am:3')
  })

  it('leaves times, words, mentions and sentences alone', () => {
    for (const text of ['10:30', 'note:2', '@src/app.ts:3', 'see src/app.ts:3', 'src/app.ts', '.env:3'])
      expect(pastedLines(text)).toBeNull()
  })
})
