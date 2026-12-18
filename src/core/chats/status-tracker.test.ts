import { describe, expect, it, vi } from 'vitest'
import { DONE_MS } from '@shared/chat-status'
import { StatusTracker } from './status-tracker'

describe('StatusTracker', () => {
  it('stamps when a chat became busy, and keeps it while it stays busy (12.19)', () => {
    let now = 100
    const tracker = new StatusTracker(
      () => false,
      () => {},
      () => now,
    )
    tracker.set('a', { type: 'compacting' })
    now = 200
    tracker.set('a', { type: 'replying' })
    tracker.set('a', { type: 'replying', needsYou: true })
    expect(tracker.get('a')).toEqual({ type: 'replying', needsYou: true, since: 100 })
    tracker.set('a', { type: 'unread' })
    expect(tracker.get('a')).toEqual({ type: 'unread' })
    now = 300
    tracker.set('a', { type: 'replying' })
    expect(tracker.get('a')).toEqual({ type: 'replying', since: 300 })
  })

  it('shows done for a few seconds when you watched a reply finish', () => {
    vi.useFakeTimers()
    const tracker = new StatusTracker(
      () => true,
      () => {},
    )
    tracker.setViewing('a')
    expect(tracker.finished('a', 'complete')).toBe(false)
    expect(tracker.get('a')).toEqual({ type: 'done', at: expect.any(Number) })
    // Looking again doesn't cut it short.
    tracker.markSeen()
    expect(tracker.get('a')).toMatchObject({ type: 'done' })
    vi.advanceTimersByTime(DONE_MS)
    expect(tracker.get('a')).toBeNull()
    vi.useRealTimers()
  })

  it('gives a second finish its full few seconds', () => {
    vi.useFakeTimers()
    const tracker = new StatusTracker(
      () => true,
      () => {},
    )
    tracker.setViewing('a')
    tracker.finished('a', 'complete')
    vi.advanceTimersByTime(DONE_MS / 2)
    tracker.set('a', { type: 'replying' })
    tracker.finished('a', 'complete')
    // The first finish's timer would have cleared it here.
    vi.advanceTimersByTime(DONE_MS / 2)
    expect(tracker.get('a')).toMatchObject({ type: 'done' })
    vi.advanceTimersByTime(DONE_MS / 2)
    expect(tracker.get('a')).toBeNull()
    vi.useRealTimers()
  })

  it('leaves a newer status alone when done runs out', () => {
    vi.useFakeTimers()
    const tracker = new StatusTracker(
      () => true,
      () => {},
    )
    tracker.setViewing('a')
    tracker.finished('a', 'complete')
    tracker.set('a', { type: 'replying' })
    vi.advanceTimersByTime(DONE_MS)
    expect(tracker.get('a')).toMatchObject({ type: 'replying' })
    vi.useRealTimers()
  })

  it('shows nothing for a reply you stopped or watched fail', () => {
    const tracker = new StatusTracker(
      () => true,
      () => {},
    )
    tracker.setViewing('a')
    tracker.finished('a', 'stopped')
    expect(tracker.get('a')).toBeNull()
    tracker.finished('a', 'error')
    expect(tracker.get('a')).toBeNull()
  })

  it('keeps what a reply is doing through a wait for you or a retry', () => {
    const tracker = new StatusTracker(
      () => false,
      () => {},
    )
    const tool = { type: 'tool', name: 'bash', summary: 'Run pnpm test' } as const
    tracker.set('a', { type: 'replying' })
    tracker.doing('a', tool)
    tracker.set('a', { type: 'replying', retry: { reason: 'Rate limited', attempt: 1, at: 0 } })
    expect(tracker.get('a')).toMatchObject({ activity: tool })
    tracker.set('a', { type: 'replying', needsYou: true, activity: tool })
    // Allowed: it says it's running again.
    tracker.set('a', { type: 'replying' })
    expect(tracker.get('a')).toMatchObject({ activity: tool })
    tracker.doing('a', { type: 'writing' })
    expect(tracker.get('a')).toMatchObject({ activity: { type: 'writing' } })
  })

  it("doesn't name the last tool for a wait that isn't a tool's (Keep going?, a sign-in)", () => {
    const tracker = new StatusTracker(
      () => false,
      () => {},
    )
    tracker.set('a', { type: 'replying' })
    tracker.doing('a', { type: 'tool', name: 'read_file', summary: 'Read package.json' })
    tracker.set('a', { type: 'replying', needsYou: true })
    expect(tracker.get('a')).not.toHaveProperty('activity')
  })

  it("ignores what a reply is doing once it isn't replying", () => {
    const tracker = new StatusTracker(
      () => false,
      () => {},
    )
    tracker.doing('a', { type: 'writing' })
    expect(tracker.get('a')).toBeNull()
    tracker.set('a', { type: 'compacting' })
    tracker.doing('a', { type: 'writing' })
    expect(tracker.get('a')).toMatchObject({ type: 'compacting' })
    expect(tracker.get('a')).not.toHaveProperty('activity')
  })
})
