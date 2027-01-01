import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SNOOZE_LOOK_MAX_MS, SNOOZE_RETRY_MS, Snoozes } from './snoozes'

describe('Snoozes', () => {
  let now: number
  let snoozed: { id: string; until: number }[]
  let woke: string[][]
  let snoozes: Snoozes

  beforeEach(() => {
    vi.useFakeTimers()
    now = 1_000_000
    vi.setSystemTime(now)
    snoozed = []
    woke = []
    snoozes = new Snoozes({
      snoozed: async () => snoozed,
      wake: async (ids) => {
        snoozed = snoozed.filter((s) => !ids.includes(s.id))
      },
      woke: (ids) => woke.push(ids),
      now: () => Date.now(),
    })
  })

  afterEach(() => {
    snoozes.stop()
    vi.useRealTimers()
  })

  it('brings back what’s due, and only that', async () => {
    snoozed = [
      { id: 'due', until: now - 1 },
      { id: 'later', until: now + 60_000 },
    ]
    expect(await snoozes.check()).toEqual(['due'])
    expect(woke).toEqual([['due']])
    expect(snoozes.isSnoozed('later')).toBe(true)
    expect(snoozes.isSnoozed('due')).toBe(false)
  })

  it('wakes on time by its own timer', async () => {
    snoozed = [{ id: 'a', until: now + 90_000 }]
    await snoozes.check()
    await vi.advanceTimersByTimeAsync(89_000)
    expect(woke).toEqual([])
    await vi.advanceTimersByTimeAsync(1_000)
    expect(woke).toEqual([['a']])
  })

  it('looks again within the hour for one far off, in case a timer ran slow', async () => {
    snoozed = [{ id: 'a', until: now + 5 * SNOOZE_LOOK_MAX_MS }]
    const look = vi.spyOn(snoozes, 'check')
    await snoozes.check()
    await vi.advanceTimersByTimeAsync(SNOOZE_LOOK_MAX_MS)
    expect(look).toHaveBeenCalledTimes(2)
    expect(woke).toEqual([])
  })

  it('tries again soon after a look fails, with nothing else snoozed to set the timer', async () => {
    let fail = true
    const flaky = new Snoozes({
      snoozed: async () => {
        if (fail) throw new Error('database is locked')
        return snoozed
      },
      wake: async (ids) => {
        snoozed = snoozed.filter((s) => !ids.includes(s.id))
      },
      woke: (ids) => woke.push(ids),
    })
    snoozed = [{ id: 'due', until: now - 1 }]
    await expect(flaky.check()).rejects.toThrow('locked')
    fail = false
    await vi.advanceTimersByTimeAsync(SNOOZE_RETRY_MS)
    expect(woke).toEqual([['due']])
    flaky.stop()
  })

  it('brings one back early without saying so', async () => {
    snoozed = [{ id: 'a', until: now + 60_000 }]
    await snoozes.check()
    await snoozes.bringBack('a')
    expect(snoozed).toEqual([])
    expect(woke).toEqual([])
    expect(snoozes.isSnoozed('a')).toBe(false)
    // One that isn't snoozed is left alone.
    await snoozes.bringBack('b')
  })

  it('looks once at a time, and again after when asked meanwhile', async () => {
    let calls = 0
    const slow = new Snoozes({
      snoozed: async () => {
        calls++
        return []
      },
      wake: async () => {},
      woke: () => {},
    })
    await Promise.all([slow.check(), slow.check(), slow.check()])
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toBe(2)
    slow.stop()
  })
})
