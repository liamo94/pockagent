import { describe, expect, it } from 'vitest'
import { costOf } from '@shared/pricing'
import { estimateUsage, fromProviderUsage, fromSdkUsage, NO_USAGE, sumUsage, withPrice } from './usage'

describe('usage', () => {
  it('converts the SDK shape, leaving out details that are zero or missing', () => {
    expect(
      fromSdkUsage({
        inputTokens: 100,
        outputTokens: 20,
        totalTokens: 120,
        inputTokenDetails: { noCacheTokens: 60, cacheReadTokens: 40, cacheWriteTokens: undefined },
        outputTokenDetails: { textTokens: 20, reasoningTokens: 0 },
      }),
    ).toEqual({ inputTokens: 100, outputTokens: 20, cachedInputTokens: 40, contextTokens: 100 })
    expect(
      fromSdkUsage({
        inputTokens: 100,
        outputTokens: 20,
        totalTokens: 120,
        inputTokenDetails: { noCacheTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 90 },
        outputTokenDetails: { textTokens: 20, reasoningTokens: undefined },
      }),
    ).toEqual({ inputTokens: 100, outputTokens: 20, cacheWriteTokens: 90, contextTokens: 100 })
  })

  it('keeps what a plan’s harness says the call would have cost at API prices', () => {
    const usage = fromSdkUsage(
      {
        inputTokens: 10,
        outputTokens: 2,
        totalTokens: 12,
        inputTokenDetails: { noCacheTokens: 10, cacheReadTokens: undefined, cacheWriteTokens: undefined },
        outputTokenDetails: { textTokens: 2, reasoningTokens: undefined },
      },
      { plan: { apiCost: 0.04 } },
    )
    expect(usage).toEqual({ inputTokens: 10, outputTokens: 2, apiCost: 0.04, contextTokens: 10 })
    expect(sumUsage(usage, usage).apiCost).toBeCloseTo(0.08)
  })

  it('keeps what OpenRouter says it billed, and the price wins back once part of a sum wasn’t billed', () => {
    const call = { inputTokens: 10, outputTokens: 2, totalTokens: 12, inputTokenDetails: {}, outputTokenDetails: {} }
    const billed = fromSdkUsage(call as never, { openrouter: { usage: { cost: 0.002 } } })
    expect(billed).toEqual({ inputTokens: 10, outputTokens: 2, billed: 0.002, contextTokens: 10 })
    expect(costOf(withPrice(billed, { input: 1000, output: 1000 }))).toBe(0.002)
    expect(sumUsage(billed, billed).billed).toBeCloseTo(0.004)
    expect(sumUsage(NO_USAGE, billed).billed).toBe(0.002)
    expect(sumUsage(billed, estimateUsage(5, 'cut off')).billed).toBeUndefined()
  })

  it('adds two counts, details included', () => {
    expect(
      sumUsage(
        { inputTokens: 10, outputTokens: 5, reasoningTokens: 2 },
        { inputTokens: 1, outputTokens: 1, cachedInputTokens: 3 },
      ),
    ).toEqual({ inputTokens: 11, outputTokens: 6, reasoningTokens: 2, cachedInputTokens: 3, promptTokens: 10 })
    expect(sumUsage(NO_USAGE, NO_USAGE)).toEqual(NO_USAGE)
  })

  it('keeps the size of the newest call, which is the chat’s size, not the sum', () => {
    const first = { inputTokens: 100, outputTokens: 10, contextTokens: 100 }
    const second = { inputTokens: 120, outputTokens: 10, contextTokens: 120 }
    expect(sumUsage(first, second)).toMatchObject({ inputTokens: 220, contextTokens: 120 })
    // An estimate of a call that broke off doesn't know the size.
    expect(sumUsage(first, { inputTokens: 115, outputTokens: 3, estimated: true }).contextTokens).toBeUndefined()
  })

  it('keeps the biggest prompt of any one call, for a long prompt’s price (7.23)', () => {
    const price = { input: 1, output: 1, tiers: [{ above: 100, input: 5, output: 5 }] }
    const first = withPrice({ inputTokens: 80, outputTokens: 0, contextTokens: 80 }, price)
    const second = withPrice({ inputTokens: 90, outputTokens: 0, contextTokens: 90 }, price)
    // Two calls under 100 each are at the usual price, though their input adds up to 170.
    expect(sumUsage(first, second)).toMatchObject({ inputTokens: 170, promptTokens: 90 })
    expect(costOf(sumUsage(first, second))).toBe(170 / 1_000_000)
    // So is a continued reply, which keeps no size, and one whose last call is an estimate.
    const continued = sumUsage(first, second)
    delete continued.contextTokens
    expect(costOf(continued)).toBe(170 / 1_000_000)
    expect(costOf(sumUsage(first, withPrice(estimateUsage(95, ''), price)))).toBe(175 / 1_000_000)
    // One call past it puts the sum at its price.
    expect(costOf(sumUsage(first, { ...second, inputTokens: 120, contextTokens: 120 }))).toBe((200 * 5) / 1_000_000)
    // One call alone needs no more than its own count.
    expect(sumUsage(NO_USAGE, second)).not.toHaveProperty('promptTokens')
  })

  it('keeps the price, and says when part of a sum is an estimate', () => {
    const price = { input: 1, output: 5 }
    const real = withPrice({ inputTokens: 10, outputTokens: 5, cacheWriteTokens: 8 }, price)
    expect(sumUsage(real, { inputTokens: 1, outputTokens: 1, cacheWriteTokens: 1, estimated: true })).toEqual({
      inputTokens: 11,
      outputTokens: 6,
      cacheWriteTokens: 9,
      estimated: true,
      price,
      promptTokens: 10,
    })
    expect(withPrice(NO_USAGE, undefined)).toEqual(NO_USAGE)
  })

  it('estimates what a reply that broke off read and wrote', () => {
    // 8 characters written.
    expect(estimateUsage(14, 'Hi there')).toEqual({ inputTokens: 14, outputTokens: 2, estimated: true })
  })
})

describe('the 1-hour cache', () => {
  const price = { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 }

  it('reads Anthropic’s split of writes by how long they last', () => {
    const usage = fromProviderUsage({
      inputTokens: { total: 10_012, noCache: 4, cacheRead: 0, cacheWrite: 10_008 },
      outputTokens: { total: 43, text: 43, reasoning: undefined },
      raw: { cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 10_008 } },
    })
    expect(usage).toMatchObject({ cacheWriteTokens: 10_008, cacheWriteHourTokens: 10_008 })
    expect(sumUsage(usage, usage).cacheWriteHourTokens).toBe(20_016)
  })

  it('prices an hour’s writes at twice the input price, unless the model says otherwise', () => {
    const usage = {
      inputTokens: 1_000_000,
      outputTokens: 0,
      cacheWriteTokens: 1_000_000,
      cacheWriteHourTokens: 400_000,
    }
    expect(costOf({ ...usage, price })).toBeCloseTo(0.6 * 1.25 + 0.4 * 2)
    expect(costOf({ ...usage, price: { ...price, cacheWriteHour: 3 } })).toBeCloseTo(0.6 * 1.25 + 0.4 * 3)
  })
})
