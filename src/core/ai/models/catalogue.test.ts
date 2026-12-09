import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { costOf, costTier, formatPrice, priceAt } from '@shared/pricing'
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

  it('keeps a long prompt’s prices from tiers, or the older context_over_200k (7.23)', () => {
    const entries = extractEntries(
      {
        anthropic: {
          models: {
            'claude-haiku-5-5': {
              cost: {
                input: 0.1,
                output: 0.5,
                cache_read: 0.01,
                cache_write: 0.125,
                tiers: [
                  {
                    input: 0.5,
                    output: 2.5,
                    cache_read: 0.05,
                    cache_write: 0.625,
                    tier: { type: 'context', size: 100000 },
                  },
                ],
              },
            },
          },
        },
        openai: {
          models: {
            // Both ways written: tiers wins, since context_over_200k is named for 200K whatever the size.
            'gpt-6-sol': {
              cost: {
                input: 2,
                output: 10,
                tiers: [{ input: 4, output: 15, tier: { type: 'context', size: 272000 } }],
                context_over_200k: { input: 4, output: 15 },
              },
            },
            'gpt-old': { cost: { input: 1, output: 4, context_over_200k: { input: 2, output: 8 } } },
            // Two tiers, written largest first; and one of a kind we don't know, which is left out.
            coder: {
              cost: {
                input: 1,
                output: 4,
                tiers: [
                  { input: 3, output: 12, tier: { type: 'context', size: 128000 } },
                  { input: 2, output: 8, tier: { type: 'context', size: 32000 } },
                  { input: 9, output: 9, tier: { type: 'time', size: 5 } },
                ],
              },
            },
          },
        },
      },
      ids,
    )
    expect(entries.anthropic!['claude-haiku-5-5']!.price).toEqual({
      input: 0.1,
      output: 0.5,
      cacheRead: 0.01,
      cacheWrite: 0.125,
      tiers: [{ above: 100000, input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 }],
    })
    expect(entries.openai!['gpt-6-sol']!.price!.tiers).toEqual([{ above: 272000, input: 4, output: 15 }])
    expect(entries.openai!['gpt-old']!.price!.tiers).toEqual([{ above: 200000, input: 2, output: 8 }])
    expect(entries.openai!.coder!.price!.tiers!.map((t) => t.above)).toEqual([32000, 128000])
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

  describe('long prompts (7.23)', () => {
    const haiku = {
      input: 0.1,
      output: 0.5,
      cacheRead: 0.01,
      cacheWrite: 0.125,
      tiers: [{ above: 100_000, input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 }],
    }

    it('charges every token of a call past the size at the tier’s price, output too', () => {
      const short = { inputTokens: 100_000, outputTokens: 1000, price: haiku }
      expect(costOf(short)).toBeCloseTo((100_000 * 0.1 + 1000 * 0.5) / 1e6)
      const long = { inputTokens: 120_000, cachedInputTokens: 100_000, outputTokens: 1000, price: haiku }
      expect(costOf(long)).toBeCloseTo((20_000 * 0.5 + 100_000 * 0.05 + 1000 * 2.5) / 1e6)
    })

    it('goes by the last call’s prompt for a reply in two goes', () => {
      // 70K + 80K in, but neither call was past 100K.
      const usage = { inputTokens: 150_000, contextTokens: 80_000, outputTokens: 0, price: haiku }
      expect(costOf(usage)).toBeCloseTo(0.015)
    })

    it('scales a cache price the tier leaves out with its input price', () => {
      const gpt = {
        input: 2,
        output: 10,
        cacheRead: 0.2,
        cacheWriteHour: 5,
        tiers: [{ above: 272_000, input: 4, output: 15 }],
      }
      expect(priceAt(gpt, 300_000)).toEqual({ input: 4, output: 15, cacheRead: 0.4, cacheWriteHour: 10 })
      expect(priceAt(gpt, 272_000)).toBe(gpt)
    })

    it('picks the highest tier the prompt is past', () => {
      const coder = {
        input: 1,
        output: 4,
        tiers: [
          { above: 32_000, input: 2, output: 8 },
          { above: 128_000, input: 3, output: 12 },
        ],
      }
      expect(priceAt(coder, 50_000).input).toBe(2)
      expect(priceAt(coder, 200_000).input).toBe(3)
    })

    it('says so in the price', () => {
      expect(formatPrice(haiku)).toBe('$0.1 in · $0.5 out per million tokens, 5× past 100K')
      expect(formatPrice({ input: 2, output: 10, tiers: [{ above: 272_000, input: 4, output: 15 }] })).toBe(
        '$2 in · $10 out per million tokens, 2× in, 1.5× out past 272K',
      )
    })

    it('keeps the label on the usual price', () => {
      expect(costTier(haiku)).toBe('Cheap')
    })
  })
})
