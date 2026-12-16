import { describe, expect, it } from 'vitest'
import { replyEnding, whyNotRun } from './tool-endings'

describe('replyEnding', () => {
  it('tells a reply you stopped from one the app quit during', () => {
    expect(replyEnding({ status: 'stopped', finishReason: null })).toBe('stopped')
    expect(replyEnding({ status: 'stopped', finishReason: 'interrupted' })).toBe('quit')
    expect(replyEnding({ status: 'error', finishReason: null })).toBe('failed')
  })

  it('has nothing to say about a finished or running reply', () => {
    expect(replyEnding({ status: 'complete', finishReason: 'stop' })).toBeNull()
    expect(replyEnding({ status: 'streaming', finishReason: null })).toBeNull()
  })
})

describe('whyNotRun', () => {
  it('says why each unfinished call stopped', () => {
    expect(whyNotRun('queued', 'stopped')).toBe('It was next when you stopped the reply, so it never ran.')
    expect(whyNotRun('awaiting-approval', 'quit')).toBe('It was waiting for your yes when pockagent quit.')
    expect(whyNotRun('running', 'failed')).toBe(
      'It was running when the reply failed, so it may have done only part of its work.',
    )
  })

  it('says nothing for a call that finished, or a reply that ended normally', () => {
    expect(whyNotRun('done', 'stopped')).toBeNull()
    expect(whyNotRun('denied', 'stopped')).toBeNull()
    expect(whyNotRun('queued', null)).toBeNull()
  })
})

describe('a reply the Mac’s sleep stopped (12.26)', () => {
  it('says so', () => {
    expect(replyEnding({ status: 'stopped', finishReason: 'slept' })).toBe('slept')
    expect(whyNotRun('running', 'slept')).toBe(
      'It was running when your Mac went to sleep, so it may have done only part of its work.',
    )
  })
})
