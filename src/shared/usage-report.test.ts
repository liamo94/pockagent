import { describe, expect, it } from 'vitest'
import type { UsageEntry } from './types'
import { chatOwner, costByChat, rangeStart, usageReport, whyNoCost } from './usage-report'

const sonnet = { providerId: 'anthropic', modelId: 'claude-sonnet' } as const
const haiku = { providerId: 'anthropic', modelId: 'claude-haiku' } as const
const opus = { providerId: 'claude-code', modelId: 'opus' } as const
const price = { input: 3, output: 15 }
const now = new Date(2026, 11, 6, 15, 0).getTime() // 6 December, 3pm local
const day = (d: number, hour = 12) => new Date(2026, 11, d, hour).getTime()

const entry = (at: number, patch: Partial<UsageEntry> = {}): UsageEntry => ({
  at,
  chatId: 'c',
  kind: 'reply',
  model: sonnet,
  usage: { inputTokens: 1_000_000, outputTokens: 0, price }, // $3
  ...patch,
})

describe('usageReport', () => {
  it('starts each range in local time', () => {
    expect(rangeStart('month', now)).toBe(new Date(2026, 11, 1).getTime())
    expect(rangeStart('30-days', now)).toBe(new Date(2026, 10, 7).getTime())
    expect(rangeStart('12-months', now)).toBe(new Date(2026, 0, 1).getTime())
  })

  it('adds up the month by day, model and kind, titles included', () => {
    const entries = [
      entry(new Date(2026, 10, 30).getTime()), // last month: left out
      entry(day(1)),
      entry(day(1, 18), { kind: 'title', model: haiku, usage: { inputTokens: 100_000, outputTokens: 0, price } }),
      entry(day(5)),
      entry(day(6, 9), { model: opus, usage: { inputTokens: 500, outputTokens: 100, apiCost: 0.5 } }), // on a plan
    ]
    const report = usageReport(entries, 'month', now)

    expect(report.calls).toBe(4)
    expect(report.total).toMatchObject({ cost: 6.3, apiCost: 0.5, unpriced: 1 })
    expect(report.measure).toBe('cost')
    // A bar for each day so far, empty ones too.
    expect(report.buckets.map((b) => Math.round(b.cost * 10) / 10)).toEqual([3.3, 0, 0, 0, 3, 0])
    expect(report.buckets[5]).toMatchObject({ tokens: 600, inputTokens: 500, outputTokens: 100, calls: 1 })
    expect(report.byModel.map((m) => [m.model.modelId, m.calls])).toEqual([
      ['claude-sonnet', 2],
      ['claude-haiku', 1],
      ['opus', 1],
    ])
    expect(report.byKind.map((k) => [k.kind, k.calls])).toEqual([
      ['reply', 3],
      ['title', 1],
    ])
    expect(report.byProvider.map((p) => [p.providerId, p.calls])).toEqual([
      ['anthropic', 3],
      ['claude-code', 1],
    ])
  })

  it('splits a provider’s keys, each an account of its own (8.16a)', () => {
    const work = { model: { providerId: 'anthropic~work', modelId: 'claude-sonnet' } }
    const report = usageReport([entry(day(1)), entry(day(2), work), entry(day(3), work)], 'month', now)
    expect(report.byProvider.map((p) => [p.providerId, p.calls])).toEqual([
      ['anthropic~work', 2],
      ['anthropic', 1],
    ])
    expect(report.byModel.map((m) => `${m.model.providerId}/${m.model.modelId}`)).toEqual([
      'anthropic~work/claude-sonnet',
      'anthropic/claude-sonnet',
    ])
  })

  it('shows tokens when nothing was priced, and months over a year', () => {
    const plan = { model: opus, usage: { inputTokens: 900, outputTokens: 100 } }
    const report = usageReport([entry(day(6), plan), entry(new Date(2026, 3, 2).getTime(), plan)], '12-months', now)
    expect(report.measure).toBe('tokens')
    expect(report.buckets).toHaveLength(12)
    expect(report.buckets.map((b) => b.tokens).filter(Boolean)).toEqual([1000, 1000])
  })
})

describe('costByChat (11.5)', () => {
  it('adds up each chat, biggest spend first, with temporary and deleted chats one row each', () => {
    const cheap = { inputTokens: 100_000, outputTokens: 0, price } // $0.30
    const entries = [
      entry(day(1), { chatId: 'a' }),
      entry(day(2), { chatId: 'b', usage: cheap }),
      entry(day(3), { chatId: 'a', usage: cheap }),
      entry(day(4), { chatId: 't1', temporary: true }),
      entry(day(4), { chatId: 't2', temporary: true }),
      entry(day(5), { chatId: 'gone', usage: cheap }),
    ]
    const rows = costByChat(entries, (id) => (['a', 'b'].includes(id) ? id : null))
    expect(rows.map((r) => [r.kind === 'chat' ? r.chatId : r.kind, r.calls, r.total.cost])).toEqual([
      ['temporary', 2, 6],
      ['a', 2, 3.3],
      ['b', 1, 0.3],
      ['deleted', 1, 0.3],
    ])
  })

  it('counts a kept temporary chat as itself, calls from before it was kept too', () => {
    const rows = costByChat([entry(day(1), { chatId: 'kept', temporary: true })], (id) => (id === 'kept' ? id : null))
    expect(rows.map((r) => (r.kind === 'chat' ? r.chatId : r.kind))).toEqual(['kept'])
  })

  it('counts a worker’s calls under the chat that handed off to it (hand_off)', () => {
    const chats = [
      { id: 'parent', handOff: null, startedFrom: null },
      { id: 'worker', handOff: 'call-1', startedFrom: 'parent' },
      { id: 'orphan', handOff: 'call-2', startedFrom: 'gone' },
    ]
    const rows = costByChat(
      [entry(day(1), { chatId: 'parent' }), entry(day(1), { chatId: 'worker' }), entry(day(1), { chatId: 'orphan' })],
      chatOwner(chats),
    )
    expect(rows.map((r) => [r.kind === 'chat' ? r.chatId : r.kind, r.calls])).toEqual([
      ['parent', 2],
      ['deleted', 1],
    ])
  })
})

describe('the chart’s split and an unpriced range (12.24)', () => {
  it('keeps what the model wrote apart from what was sent, in tokens and money', () => {
    const report = usageReport(
      [entry(day(2), { usage: { inputTokens: 1_000_000, outputTokens: 100_000, price } })], // $3 in, $1.50 out
      'month',
      now,
    )
    expect(report.buckets[1]).toMatchObject({ inputTokens: 1_000_000, outputTokens: 100_000, cost: 4.5 })
    expect(report.buckets[1]!.outputCost).toBeCloseTo(1.5)
  })

  it('says why nothing has a price', () => {
    const mock = { model: { providerId: 'mock', modelId: 'mock' }, usage: { inputTokens: 10, outputTokens: 5 } }
    const plan = { model: opus, usage: { inputTokens: 10, outputTokens: 5, apiCost: 0.1 } }
    expect(whyNoCost(usageReport([entry(day(1), mock)], 'month', now))).toBe('Mock is free.')
    expect(whyNoCost(usageReport([entry(day(1), mock), entry(day(2), plan)], 'month', now))).toBe(
      'Mock is free; your plan covers these calls.',
    )
  })
})
