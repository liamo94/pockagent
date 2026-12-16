import { describe, expect, it } from 'vitest'
import { speechChunks, spokenSeconds } from './speech'

describe('speechChunks (12.25)', () => {
  it('keeps the first piece short, then fills pieces with whole lines', () => {
    const lines = ['One.', 'Two two.', 'Three three three.', 'x'.repeat(700), 'Four.']
    expect(speechChunks(lines, 60)).toEqual(['One. Two two.', 'Three three three.', 'x'.repeat(700), 'Four.'])
    expect(speechChunks(['a', 'b', 'c', 'd'], 600)).toEqual(['a b c d'])
  })
})

describe('spokenSeconds', () => {
  it('says about 150 words a minute, faster at a higher speed', () => {
    expect(spokenSeconds(Array(150).fill('word').join(' '))).toBe(60)
    expect(spokenSeconds(Array(150).fill('word').join(' '), 1.5)).toBe(40)
  })
})
