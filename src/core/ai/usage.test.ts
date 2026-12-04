import { describe, expect, it } from 'vitest'
import { fromSdkUsage, NO_USAGE, sumUsage } from './usage'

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
    ).toEqual({ inputTokens: 100, outputTokens: 20, cachedInputTokens: 40 })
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
})
