import { describe, expect, it } from 'vitest'
import {
  parseSpendingAmount,
  periodKey,
  periodStart,
  spendingLabel,
  spendingOf,
  spendingToast,
  spendingWarning,
} from './spending'
import type { UsageEntry } from './types'

const now = new Date(2026, 11, 6, 15, 0).getTime() // 6 December, 3pm local
const price = { input: 3, output: 15 }
/** $3 a million tokens in, so `dollars` worth. */
const entry = (at: number, dollars: number, patch: Partial<UsageEntry> = {}): UsageEntry => ({
  at,
  chatId: 'c',
  kind: 'reply',
  model: { providerId: 'anthropic', modelId: 'claude-sonnet' },
  usage: { inputTokens: (dollars / 3) * 1_000_000, outputTokens: 0, price },
  ...patch,
})

describe('spending', () => {
  it('starts each day and month in local time, and names them with the limit', () => {
    expect(periodStart('day', now)).toBe(new Date(2026, 11, 6).getTime())
    expect(periodStart('month', now)).toBe(new Date(2026, 11, 1).getTime())
    expect(periodKey({ amount: 10, per: 'month' }, now)).toBe('month:10:2026-12')
    expect(periodKey({ amount: 2.5, per: 'day' }, now)).toBe('day:2.5:2026-12-06')
  })

  it('adds up only money charged this period: not plan calls, nor earlier days', () => {
    const entries = [
      entry(new Date(2026, 10, 30).getTime(), 5), // last month
      entry(new Date(2026, 11, 2).getTime(), 3),
      entry(now - 1000, 5),
      // On a plan: no price, only what it would have cost.
      entry(now, 0, { usage: { inputTokens: 1000, outputTokens: 100, apiCost: 4 } }),
    ]
    const month = spendingOf(entries, { amount: 10, per: 'month' }, now)
    expect(month).toMatchObject({ spent: 8, share: 0.8, level: 'near' })
    expect(spendingOf(entries, { amount: 10, per: 'day' }, now)).toMatchObject({ spent: 5, level: 'ok' })
    expect(spendingOf(entries, { amount: 8, per: 'month' }, now).level).toBe('over')
    expect(spendingOf([], { amount: 8, per: 'month' }, now)).toMatchObject({ spent: 0, level: 'ok' })
  })

  it('says where it stands, and warns in words', () => {
    const near = spendingOf([entry(now, 8.4)], { amount: 10, per: 'month' }, now)
    expect(spendingLabel(near)).toBe('$8.40 of $10.00 this month')
    expect(spendingWarning(near)).toBe('You’ve spent $8.40 of your $10.00 limit this month (84%).')
    const over = spendingOf([entry(now, 2.6)], { amount: 2.5, per: 'day' }, now)
    expect(spendingWarning(over)).toBe(
      'You’ve passed your $2.50 limit today: $2.60 so far. Background tasks and scheduled prompts wait, and a send asks first.',
    )
    // A toast's one line (Liam's list).
    expect(spendingToast(near)).toBe('84% of your $10.00 monthly limit')
    expect(spendingToast(over)).toBe('Past your $2.50 daily limit: $2.60')
    expect(spendingToast({ ...near, key: 'Anthropic · Work' })).toBe(
      'Anthropic · Work: 84% of its $10.00 monthly limit',
    )
  })

  it('reads the amount as you might type it, and leaves a typo alone rather than turning the limit off', () => {
    expect(parseSpendingAmount('10')).toBe(10)
    expect(parseSpendingAmount(' $12.50 ')).toBe(12.5)
    expect(parseSpendingAmount('$ 1,000')).toBe(1000)
    expect(parseSpendingAmount('.5')).toBe(0.5)
    expect(parseSpendingAmount('')).toBeNull()
    expect(parseSpendingAmount('  ')).toBeNull()
    for (const typo of ['0', 'ten', '10,5', '1.2.3', '-5', '10$']) expect(parseSpendingAmount(typo)).toBeUndefined()
  })
})
