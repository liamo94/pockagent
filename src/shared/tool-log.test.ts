import { describe, expect, it } from 'vitest'
import { stoppedWhy, whoAllowed } from './tool-log'

describe('whoAllowed (12.30)', () => {
  it('says who let it run, with a line for its hover', () => {
    expect(whoAllowed({ outcome: 'done', allowedBy: 'everywhere' })).toEqual({
      label: 'Always allowed',
      hint: 'Allowed everywhere in Settings → Tools, so it doesn’t ask',
    })
    expect(whoAllowed({ outcome: 'denied', allowedBy: null }).label).toBe('Asked you')
  })

  it('says a run that never got as far as asking didn’t ask, rather than a dash', () => {
    expect(whoAllowed({ outcome: 'stopped', allowedBy: null })).toEqual({
      label: 'Didn’t ask',
      hint: 'The reply ended before it was asked about',
    })
  })
})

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
