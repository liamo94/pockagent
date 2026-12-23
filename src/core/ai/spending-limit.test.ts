import { describe, expect, it } from 'vitest'
import { pastLimitMessage, spendingWarning, type Spending, type SpendingLimit } from '@shared/spending'
import type { UsageEntry } from '@shared/types'
import { SpendingGate, SpendingWatcher, type KeyLimit, type SpendingWarned } from './spending-limit'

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

  it('watches a key’s own limit, counting only its calls, and names it (8.16a)', async () => {
    const work = { providerId: 'anthropic~work', modelId: 'claude-sonnet' }
    const world = {
      entries: [] as UsageEntry[],
      warned: new Map<string, SpendingWarned>(),
      warnings: [] as Spending[],
    }
    const now = new Date(2026, 11, 6, 15).getTime()
    const watcher = new SpendingWatcher({
      limit: () => ({ amount: 100, per: 'month' }),
      keyLimits: () => [{ providerId: 'anthropic~work', name: 'Anthropic · Work', limit: { amount: 1, per: 'day' } }],
      listUsage: async (since) => world.entries.filter((e) => e.at >= since),
      warned: (providerId) => world.warned.get(providerId ?? '') ?? null,
      setWarned: (warned, providerId) => void world.warned.set(providerId ?? '', warned),
      warn: (spending) => world.warnings.push(spending),
      now: () => now,
    })
    // The personal key's spending doesn't count towards Work's limit.
    world.entries.push(entry(now, 5))
    await watcher.check()
    expect(world.warnings).toEqual([])
    world.entries.push({ ...entry(now, 0.9), model: work })
    await watcher.check()
    await watcher.check()
    expect(world.warnings.map((w) => [w.key, w.level, w.spent])).toEqual([['Anthropic · Work', 'near', 0.9]])
    expect(spendingWarning(world.warnings[0]!)).toBe('Anthropic · Work has spent $0.90 of its $1.00 limit today (90%).')
  })

  it('warns once for calls logged together', async () => {
    const { world, watcher, levels } = setup()
    world.entries.push(entry(world.now, 9))
    await Promise.all([watcher.check(), watcher.check(), watcher.check()])
    expect(levels()).toEqual(['near'])
  })
})

describe('SpendingGate (14.4)', () => {
  const gate = (limit: SpendingLimit | null, keyLimits: KeyLimit[] = []) => {
    const world = {
      now: new Date(2026, 11, 6, 15).getTime(),
      limit,
      entries: [] as UsageEntry[],
      kept: new Map<string, string>(),
    }
    const gate = new SpendingGate({
      limit: () => world.limit,
      keyLimits: () => keyLimits,
      listUsage: async (since) => world.entries.filter((e) => e.at >= since),
      // Local and plan models cost nothing, so they never stop.
      charges: (providerId) => !['ollama', 'claude-code'].includes(providerId),
      keptGoing: (providerId) => world.kept.get(providerId ?? '') ?? null,
      setKeptGoing: (period, providerId) => void world.kept.set(providerId ?? '', period),
      now: () => world.now,
    })
    return { world, gate }
  }

  it('stops a model that charges once it’s past the limit, not before', async () => {
    const { world, gate: g } = gate({ amount: 10, per: 'month' })
    world.entries.push(entry(world.now, 9.99))
    expect(await g.stops('anthropic')).toBeNull()
    world.entries.push(entry(world.now, 0.02))
    const past = await g.stops('anthropic')
    expect(past?.level).toBe('over')
    expect(pastLimitMessage(past!)).toBe(
      'Past your $10.00 monthly limit ($10.01 so far), so it didn’t go. Keep going from the chat, or raise the limit in Settings → Usage.',
    )
    // A plan or a local model costs nothing more, so it goes.
    expect(await g.stops('claude-code')).toBeNull()
    expect(await g.stops('ollama')).toBeNull()
  })

  it('goes again once you keep going, until the month ends or the limit changes', async () => {
    const { world, gate: g } = gate({ amount: 10, per: 'month' })
    world.entries.push(entry(world.now, 12))
    await g.keepGoing('anthropic')
    expect(await g.stops('anthropic')).toBeNull()
    // A new amount you're still past starts over.
    world.limit = { amount: 11, per: 'month' }
    expect(await g.stops('anthropic')).not.toBeNull()
    await g.keepGoing('anthropic')
    // Next month starts at nothing; past it again, it stops again.
    world.now = new Date(2027, 0, 2).getTime()
    expect(await g.stops('anthropic')).toBeNull()
    world.entries.push(entry(world.now, 12))
    expect(await g.stops('anthropic')).not.toBeNull()
  })

  it('stops only the key past its own limit, named, and needs keeping going past both', async () => {
    const work = { providerId: 'anthropic~work', modelId: 'claude-sonnet' }
    const { world, gate: g } = gate({ amount: 10, per: 'month' }, [
      { providerId: 'anthropic~work', name: 'Anthropic · Work', limit: { amount: 1, per: 'day' } },
    ])
    world.entries.push({ ...entry(world.now, 2), model: work })
    expect(await g.stops('anthropic')).toBeNull()
    const past = await g.stops('anthropic~work')
    expect(past?.key).toBe('Anthropic · Work')
    expect(pastLimitMessage(past!, true)).toMatch(
      /^Anthropic · Work is past its \$1\.00 daily limit \(\$2\.00 so far\), so the task stopped here\./,
    )
    world.entries.push(entry(world.now, 9))
    // Past both: keeping going covers both.
    expect((await g.stops('anthropic~work'))?.key).toBeUndefined()
    await g.keepGoing('anthropic~work')
    expect(await g.stops('anthropic~work')).toBeNull()
    // The overall one counts for the personal key too.
    expect(await g.stops('anthropic')).toBeNull()
  })

  it('stops nothing without a limit', async () => {
    const { world, gate: g } = gate(null)
    world.entries.push(entry(world.now, 1000))
    expect(await g.stops('anthropic')).toBeNull()
  })
})
