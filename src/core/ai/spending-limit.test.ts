import { describe, expect, it } from 'vitest'
import type { Spending, SpendingLimit } from '@shared/spending'
import type { UsageEntry } from '@shared/types'
import { SpendingWatcher, type SpendingWarned } from './spending-limit'

const price = { input: 1, output: 0 }
/** $1 a million tokens in, so `dollars` worth. */
const entry = (at: number, dollars: number): UsageEntry => ({
  at,
  chatId: 'c',
  kind: 'reply',
  model: { providerId: 'anthropic', modelId: 'claude-sonnet' },
  usage: { inputTokens: dollars * 1_000_000, outputTokens: 0, price },
})

const setup = (limit: SpendingLimit | null = { amount: 10, per: 'month' }) => {
  const world = {
    now: new Date(2026, 11, 6, 15).getTime(),
    limit,
    entries: [] as UsageEntry[],
    warned: null as SpendingWarned | null,
    warnings: [] as Spending[],
  }
  const watcher = new SpendingWatcher({
    limit: () => world.limit,
    listUsage: async (since) => world.entries.filter((e) => e.at >= since),
    warned: () => world.warned,
    setWarned: (warned) => (world.warned = warned),
    warn: (spending) => world.warnings.push(spending),
    now: () => world.now,
  })
  const spend = async (dollars: number) => {
    world.entries.push(entry(world.now, dollars))
    await watcher.check()
  }
  const levels = () => world.warnings.map((w) => w.level)
  return { world, watcher, spend, levels }
}

describe('SpendingWatcher', () => {
  it('warns once at 80% and once past the limit', async () => {
    const { spend, levels } = setup()
    await spend(5)
    expect(levels()).toEqual([])
    await spend(3.5)
    await spend(0.5)
    expect(levels()).toEqual(['near'])
    await spend(2)
    await spend(1)
    expect(levels()).toEqual(['near', 'over'])
  })

  it('says nothing new when one call takes it straight past the limit and then it nears it', async () => {
    const { world, spend, levels } = setup()
    await spend(12)
    expect(levels()).toEqual(['over'])
    world.limit = { amount: 13, per: 'month' }
    await spend(0)
    // A new amount starts over: 12 of 13 is near it.
    expect(levels()).toEqual(['over', 'near'])
  })

  it('warns again in a new period, and not at all without a limit', async () => {
    const { world, spend, levels } = setup({ amount: 1, per: 'day' })
    await spend(2)
    world.now += 24 * 3_600_000
    await spend(0.5)
    expect(levels()).toEqual(['over'])
    await spend(0.5)
    expect(levels()).toEqual(['over', 'over'])

    const none = setup(null)
    await none.spend(100)
    expect(none.levels()).toEqual([])
  })

  it('warns once for calls logged together', async () => {
    const { world, watcher, levels } = setup()
    world.entries.push(entry(world.now, 9))
    await Promise.all([watcher.check(), watcher.check(), watcher.check()])
    expect(levels()).toEqual(['near'])
  })
})
