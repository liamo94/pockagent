import { describe, expect, it } from 'vitest'
import { stoppedWhy } from './tool-log'

describe('stoppedWhy (12.24)', () => {
  it('says whether a stopped run ever ran', () => {
    expect(stoppedWhy({ outcome: 'stopped', allowedBy: null })).toBe(
      'The reply ended before it was allowed, so it never ran.',
    )
    expect(stoppedWhy({ outcome: 'stopped', allowedBy: 'asked' })).toMatch(/while it ran/)
  })

  it('has nothing to say about one that finished', () => {
    expect(stoppedWhy({ outcome: 'done', allowedBy: 'no-ask' })).toBeNull()
    expect(stoppedWhy({ outcome: 'denied', allowedBy: null })).toBeNull()
  })
})
