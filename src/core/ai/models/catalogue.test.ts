import { describe, expect, it } from 'vitest'
import { costTier, formatPrice } from '@shared/pricing'
import { extractEntries } from './catalogue'

const ids = { anthropic: 'anthropic', openai: 'openai' }

describe('extractEntries', () => {
  it('keeps prices and descriptions for our providers only', () => {
    const entries = extractEntries(
      {
        openai: {
          models: {
            'gpt-x': {
              description: 'Good at things',
              cost: { input: 1, output: 5, cache_read: 0.1 },
              reasoning: true,
              tool_call: true,
              modalities: { input: ['text', 'image'] },
            },
            'gpt-free': { description: 'No price listed' },
            'gpt-empty': {},
          },
        },
        mistral: { models: { m: { cost: { input: 1, output: 1 } } } },
      },
      ids,
    )
    expect(entries).toEqual({
      openai: {
        'gpt-x': {
          price: { input: 1, output: 5 },
          about: 'Good at things',
          capabilities: { reasoning: true, tools: true, vision: true },
        },
        'gpt-free': { about: 'No price listed' },
      },
    })
  })

  it('survives junk', () => {
    expect(extractEntries(null, ids)).toEqual({})
    expect(extractEntries({ anthropic: 'nope' }, ids)).toEqual({})
  })
})

describe('costTier', () => {
  it('labels by output price', () => {
    expect(costTier({ input: 1, output: 5 })).toBe('Cheap') // Haiku, mini
    expect(costTier({ input: 3, output: 15 })).toBe('Mid') // Sonnet
    expect(costTier({ input: 5, output: 25 })).toBe('Pricey') // Opus
    expect(costTier({ input: 30, output: 180 })).toBe('Very expensive') // Pro
  })

  it('formats the exact numbers for the tooltip', () => {
    expect(formatPrice({ input: 0.075, output: 4.5 })).toBe('$0.075 in · $4.5 out per million tokens')
  })
})
