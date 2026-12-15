import { describe, expect, it } from 'vitest'
import {
  cacheHitLabel,
  cacheLabel,
  chartScale,
  describeTotal,
  describeUsage,
  estimateLabel,
  formatCost,
  totalLabel,
  totalUsage,
  usageLabel,
} from './usage-display'

const price = { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 }

describe('usage display', () => {
  it('formats costs, keeping small ones readable', () => {
    expect(formatCost(1234.5)).toBe('$1,234.50')
    expect(formatCost(1.234)).toBe('$1.23')
    expect(formatCost(0.5)).toBe('$0.50')
    expect(formatCost(0.016875)).toBe('$0.017')
    expect(formatCost(0.0031)).toBe('$0.0031')
    expect(formatCost(0.00001)).toBe('<$0.0001')
    expect(formatCost(0)).toBe('$0')
  })

  it('labels a reply by its cost, or its tokens on a plan, with ~ for an estimate', () => {
    expect(usageLabel({ inputTokens: 1000, outputTokens: 200, price })).toBe('$0.006')
    expect(usageLabel({ inputTokens: 1000, outputTokens: 200, price, estimated: true })).toBe('~$0.006')
    expect(usageLabel({ inputTokens: 12_000, outputTokens: 450, apiCost: 0.04 })).toBe('12K tokens')
    expect(usageLabel({ inputTokens: 0, outputTokens: 0, price })).toBeNull() // stopped before a word
    expect(usageLabel(null)).toBeNull()
  })

  it('breaks a reply down for its tooltip', () => {
    expect(
      describeUsage({
        inputTokens: 12_000,
        cachedInputTokens: 10_000,
        cacheWriteTokens: 1500,
        outputTokens: 450,
        reasoningTokens: 120,
        price,
      }),
    ).toBe(
      [
        '12,000 tokens in, 10,000 read from the cache and 1,500 written to it',
        '450 tokens out, 120 of them thinking',
        '$0.017 at $3 in · $15 out per million tokens',
      ].join('\n'),
    )
    // A long prompt says which price it was charged (7.23), and a short one doesn't mention the tier.
    const tiered = { input: 0.1, output: 0.5, tiers: [{ above: 100_000, input: 0.5, output: 2.5 }] }
    expect(describeUsage({ inputTokens: 120_000, outputTokens: 1000, price: tiered }).split('\n').at(-1)).toBe(
      '$0.063 at the price past 100K: $0.5 in · $2.5 out per million tokens',
    )
    expect(describeUsage({ inputTokens: 1000, outputTokens: 100, price: tiered }).split('\n').at(-1)).toBe(
      '$0.00015 at $0.1 in · $0.5 out per million tokens',
    )
    expect(describeUsage({ inputTokens: 10, outputTokens: 2, apiCost: 0.04, estimated: true })).toBe(
      [
        '10 tokens in',
        '2 tokens out',
        'Your plan covers it. About $0.04 at API prices.',
        'Estimated: it stopped before the provider counted it.',
      ].join('\n'),
    )
    // OpenRouter's cost isn't the list price times the tokens, so it doesn't claim to be.
    expect(describeUsage({ inputTokens: 10, outputTokens: 2, price, billed: 0.002 })).toBe(
      ['10 tokens in', '2 tokens out', '$0.002, as the provider billed it'].join('\n'),
    )
  })

  it('says what a request did with the prompt cache', () => {
    const usage = { inputTokens: 12_000, outputTokens: 450, price }
    expect(cacheLabel(usage)).toBe('None')
    expect(cacheLabel({ ...usage, cacheWriteTokens: 11_000 })).toBe('11,000 written')
    expect(cacheLabel({ ...usage, cachedInputTokens: 10_000, cacheWriteTokens: 1500 })).toBe(
      '10,000 read · 1,500 written',
    )
    expect(cacheHitLabel(usage)).toBeNull()
    expect(cacheHitLabel({ ...usage, cachedInputTokens: 10_000 })).toBe('10K from cache')
  })

  it('says how much of a chat was read from the cache', () => {
    const total = totalUsage([
      { inputTokens: 11_000, cacheWriteTokens: 11_000, outputTokens: 400, price },
      { inputTokens: 12_000, cachedInputTokens: 11_000, cacheWriteTokens: 1000, outputTokens: 400, price },
    ])
    expect(total.cachedInputTokens).toBe(11_000)
    expect(describeTotal(total).split('\n').slice(1, 3)).toEqual([
      '23,000 tokens in, 800 out',
      '11,000 of the tokens in read from the cache, for less',
    ])
  })

  it('adds up a chat, each reply at its own price', () => {
    const total = totalUsage([
      null, // your messages have no usage
      { inputTokens: 1_000_000, outputTokens: 0, price: { input: 3, output: 15 } },
      { inputTokens: 1_000_000, outputTokens: 0, price: { input: 1, output: 5 }, estimated: true },
      { inputTokens: 500, outputTokens: 100, apiCost: 0.5 }, // on a plan
    ])
    expect(total).toEqual({
      inputTokens: 2_000_500,
      cachedInputTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: 100,
      reasoningTokens: 0,
      cost: 4,
      apiCost: 0.5,
      unpriced: 1,
      estimated: true,
    })
    expect(totalLabel(total)).toBe('~$4.00')
    expect(describeTotal(total)).toBe(
      [
        'This chat so far',
        '2,000,500 tokens in, 100 out',
        '$4.00, partly estimated',
        '1 reply isn’t in the cost: on your plan, or at a price nobody knows.',
        'Your plan covers it. About $0.50 at API prices.',
        'Every reply sends the whole chat again, so tokens in add up fast.',
        'Replies you regenerated or edited away aren’t counted, though they were charged.',
      ].join('\n'),
    )
    // All on a plan: the tokens are the total, so there's no cost to leave anything out of.
    const plan = totalUsage([{ inputTokens: 900, outputTokens: 100 }])
    expect(totalLabel(plan)).toBe('1K tokens')
    expect(describeTotal(plan)).not.toContain('in the cost')
    // A reply stopped before a word has nothing to price.
    expect(totalUsage([{ inputTokens: 0, outputTokens: 0 }]).unpriced).toBe(0)
    expect(totalLabel(totalUsage([]))).toBeNull()
  })

  it('says how far off the estimate was', () => {
    expect(estimateLabel(9_600, 10_000)).toBe('9,600 · 4% low')
    expect(estimateLabel(12_000, 10_000)).toBe('12,000 · 20% high')
    expect(estimateLabel(10_020, 10_000)).toBe('10,020 · right')
  })
})

describe('chartScale', () => {
  it('gives three even, round gridlines reaching the tallest bar (12.21)', () => {
    expect(chartScale(28_000)).toEqual([10_000, 20_000, 30_000])
    expect(chartScale(35_000)).toEqual([12_000, 24_000, 36_000])
    expect(chartScale(9_000)).toEqual([3_000, 6_000, 9_000])
    expect(chartScale(0.42)).toEqual([0.15, 0.3, 0.45])
    expect(chartScale(7)).toEqual([2.5, 5, 7.5])
    expect(chartScale(0)).toEqual([])
  })
})
