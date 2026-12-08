import { describe, expect, it } from 'vitest'
import { memoryTokens, rememberedFact } from './memory'

describe('rememberedFact', () => {
  it('keeps what follows "remember" at the start of a message', () => {
    expect(rememberedFact('remember that I use pnpm')).toBe('I use pnpm')
    expect(rememberedFact('Remember: British spelling, please.')).toBe('British spelling, please.')
    expect(rememberedFact('  REMEMBER my editor is Zed')).toBe('My editor is Zed')
    expect(rememberedFact('remember that\nwe deploy on Fridays')).toBe('We deploy on Fridays')
  })

  it('leaves questions and other messages alone', () => {
    expect(rememberedFact('remember when we fixed that bug?')).toBeNull()
    expect(rememberedFact('Do you remember my name')).toBeNull()
    expect(rememberedFact('remember')).toBeNull()
    expect(rememberedFact('remembered the milk')).toBeNull()
  })
})

describe('memoryTokens', () => {
  it('is nothing with no facts, and grows with them', () => {
    expect(memoryTokens([])).toBe(0)
    expect(memoryTokens([{ text: 'x'.repeat(400) }])).toBeGreaterThan(100)
  })
})
