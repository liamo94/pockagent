import { describe, expect, it } from 'vitest'
import { costOf } from '@shared/pricing'
import { estimateUsage, fromSdkUsage, NO_USAGE, sumUsage, withPrice } from './usage'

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
    ).toEqual({ inputTokens: 11, outputTokens: 6, reasoningTokens: 2, cachedInputTokens: 3 })
    expect(sumUsage(NO_USAGE, NO_USAGE)).toEqual(NO_USAGE)
  })

  it('keeps the size of the newest call, which is the chat’s size, not the sum', () => {
    const first = { inputTokens: 100, outputTokens: 10, contextTokens: 100 }
    const second = { inputTokens: 120, outputTokens: 10, contextTokens: 120 }
    expect(sumUsage(first, second)).toMatchObject({ inputTokens: 220, contextTokens: 120 })
    // An estimate of a call that broke off doesn't know the size.
    expect(sumUsage(first, { inputTokens: 115, outputTokens: 3, estimated: true }).contextTokens).toBeUndefined()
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
    })
    expect(withPrice(NO_USAGE, undefined)).toEqual(NO_USAGE)
  })

  it('estimates what a reply that broke off read and wrote', () => {
    // 8 characters written.
    expect(estimateUsage(14, 'Hi there')).toEqual({ inputTokens: 14, outputTokens: 2, estimated: true })
  })
})
