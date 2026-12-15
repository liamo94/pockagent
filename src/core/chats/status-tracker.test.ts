import { describe, expect, it } from 'vitest'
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
})
