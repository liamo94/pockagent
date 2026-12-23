import { describe, expect, it } from 'vitest'
import { embedderLabel, embeddingCost } from './embeddings'

describe('embeddingCost', () => {
  it('says what a thousand pages cost, or that it’s free on the Mac', () => {
    expect(embeddingCost({ local: false, price: { input: 0.02, output: 0 } })).toBe(
      '$0.02 per million tokens, about 1¢ for a thousand pages',
    )
    expect(embeddingCost({ local: false, price: { input: 0.15, output: 0 } })).toBe(
      '$0.15 per million tokens, about 8¢ for a thousand pages',
    )
    expect(embeddingCost({ local: true, price: { input: 0, output: 0 } })).toBe('free, on this Mac')
    expect(embeddingCost({ local: false })).toBe('free')
    expect(embedderLabel({ name: 'text-embedding-3-small', provider: 'OpenAI' })).toBe(
      'text-embedding-3-small · OpenAI',
    )
  })
})
