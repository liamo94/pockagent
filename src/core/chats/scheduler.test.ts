import { describe, expect, it, vi } from 'vitest'
import type { SavedPrompt } from '@shared/types'
import { Scheduler } from './scheduler'

const prompt = (id: string, schedule: SavedPrompt['schedule'], scheduledAt: number | null): SavedPrompt =>
  ({ id, name: id, text: 'Go', schedule, scheduledAt }) as SavedPrompt

describe('the scheduler (9.15)', () => {
  it('starts each prompt that came due once, marked before it starts, and leaves the rest', async () => {
    const now = new Date(2026, 11, 14, 9, 30).getTime()
    const prompts = [
      prompt('due', { kind: 'days', days: [1], time: '09:00' }, new Date(2026, 11, 7, 9, 0).getTime()),
      prompt('ran', { kind: 'days', days: [1], time: '09:00' }, new Date(2026, 11, 14, 9, 1).getTime()),
      prompt('off', null, null),
    ]
    const order: string[] = []
    const store = {
      listPrompts: async () => prompts,
      markScheduled: vi.fn(async (id: string, at: number) => {
        order.push(`mark:${id}`)
        prompts.find((p) => p.id === id)!.scheduledAt = at
      }),
    }
    const run = vi.fn(async (p: SavedPrompt, due: Date) => void order.push(`run:${p.id}@${due.getHours()}`))
    const scheduler = new Scheduler({ store, run, now: () => now })
    expect(await scheduler.check()).toEqual(['due'])
    expect(order).toEqual(['mark:due', 'run:due@9'])
    // The next check in the same minute starts nothing.
    expect(await scheduler.check()).toEqual([])
  })

  it('says when a run couldn’t start, and doesn’t try it again until it’s due again', async () => {
    const prompts = [prompt('broken', { kind: 'hours', every: 1 }, 0)]
    const errors: string[] = []
    const scheduler = new Scheduler({
      store: {
        listPrompts: async () => prompts,
        markScheduled: async (_id, at) => void (prompts[0]!.scheduledAt = at),
      },
      run: async () => {
        throw new Error('No key.')
      },
      onError: (p, error) => void errors.push(`${p.id}: ${error.message}`),
      now: () => new Date(2026, 11, 14, 9, 30).getTime(),
    })
    await scheduler.check()
    await scheduler.check()
    expect(errors).toEqual(['broken: No key.'])
  })
})
