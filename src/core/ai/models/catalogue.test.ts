import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { costOf, costTier, formatPrice } from '@shared/pricing'
import { extractEntries, ModelCatalogue } from './catalogue'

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
      // Kept, though models.dev has none of its models, so it isn't fetched again at every start.
      anthropic: {},
      openai: {
        'gpt-x': {
          price: { input: 1, output: 5, cacheRead: 0.1 },
          about: 'Good at things',
          capabilities: { reasoning: true, tools: true, vision: true, pdf: false },
        },
        'gpt-free': { about: 'No price listed' },
      },
    })
  })

  it('keeps context limits, and skips models that list none', () => {
    const entries = extractEntries(
      {
        anthropic: { models: { claude: { limit: { context: 200000, output: 64000 } } } },
        openai: {
          models: {
            gpt: { limit: { context: 400000, input: 272000, output: 128000 } },
            'gpt-image': { limit: { context: 0, input: 0, output: 0 } },
          },
        },
      },
      ids,
    )
    expect(entries).toEqual({
      anthropic: { claude: { limits: { context: 200000, output: 64000 } } },
      openai: { gpt: { limits: { context: 400000, input: 272000, output: 128000 } } },
    })
  })

  it('survives junk', () => {
    expect(extractEntries(null, ids)).toEqual({ anthropic: {}, openai: {} })
    expect(extractEntries({ anthropic: 'nope' }, ids)).toEqual({ anthropic: {}, openai: {} })
  })
})

describe('ModelCatalogue', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('fetches again straight away when its cache is from an older version', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'catalogue-')), 'models.json')
    writeFileSync(file, JSON.stringify({ fetchedAt: Date.now(), entries: { anthropic: { claude: { about: 'Old' } } } }))
    const fresh = { anthropic: { models: { claude: { description: 'New', limit: { context: 200000 } } } } }
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(fresh)),
    )

    const catalogue = new ModelCatalogue(file, ids)
    const claude = { providerId: 'anthropic', modelId: 'claude' } as const
    expect(catalogue.get(claude).about).toBe('Old') // until the new one arrives
    expect(await catalogue.refresh()).toBe(true)
    expect(catalogue.get(claude)).toEqual({ about: 'New', limits: { context: 200000 } })
    // Saved with the version, so the next start doesn't fetch again.
    expect(await new ModelCatalogue(file, ids).refresh()).toBe(false)
    // Until a provider is added that it has nothing saved for.
    expect(await new ModelCatalogue(file, { ...ids, gemini: 'google' }).refresh()).toBe(true)
  })
})

describe('costTier', () => {
  it('labels by output price', () => {
    expect(costTier({ input: 1, output: 5 })).toBe('Cheap') // Haiku, mini
    expect(costTier({ input: 3, output: 15 })).toBe('Mid') // Sonnet
    expect(costTier({ input: 5, output: 25 })).toBe('Pricey') // Opus
    expect(costTier({ input: 30, output: 180 })).toBe('Very expensive') // Pro
  })

  it('works out a reply’s cost at the price saved with it, cache reads and writes at their own prices', () => {
    const price = { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 }
    // 1M tokens in, of which 600K came from the cache and 200K went into it, and 100K out.
    const usage = {
      inputTokens: 1_000_000,
      cachedInputTokens: 600_000,
      cacheWriteTokens: 200_000,
      outputTokens: 100_000,
    }
    expect(costOf({ ...usage, price })).toBeCloseTo(0.2 * 3 + 0.6 * 0.3 + 0.2 * 3.75 + 0.1 * 15)
    // Without cache prices, cached tokens cost what any input does.
    expect(costOf({ ...usage, price: { input: 3, output: 15 } })).toBeCloseTo(3 + 1.5)
    expect(costOf(usage)).toBeNull() // a plan, or a price nobody knows
  })

  it('prices a transcription by the minute, and not at all when its length isn’t known', () => {
    const price = { input: 0, output: 0, audioMinute: 0.006 }
    expect(costOf({ inputTokens: 0, outputTokens: 0, audioSeconds: 90, price })).toBeCloseTo(0.009)
    expect(costOf({ inputTokens: 0, outputTokens: 0, price })).toBeNull()
  })

  it('formats the exact numbers for the tooltip', () => {
    expect(formatPrice({ input: 0.075, output: 4.5 })).toBe('$0.075 in · $4.5 out per million tokens')
  })
})
