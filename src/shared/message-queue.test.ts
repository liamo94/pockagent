import { describe, expect, it } from 'vitest'
import { joinDrafts, sendsQueued } from './message-queue'
import type { Message } from './types'

const message = (role: Message['role'], status: Message['status'] = 'complete', updatedAt = 20): Message =>
  ({ role, status, updatedAt }) as Message

describe('joinDrafts', () => {
  it('puts a blank line between the texts and keeps every attachment', () => {
    expect(joinDrafts({ text: 'one', attachments: [1] }, { text: 'two', attachments: [2] })).toEqual({
      text: 'one\n\ntwo',
      attachments: [1, 2],
    })
  })

  it('adds no blank line around an empty text', () => {
    expect(joinDrafts({ text: '', attachments: [1] }, { text: 'two', attachments: [] }).text).toBe('two')
  })
})

describe('sendsQueued', () => {
  it('sends after a reply that finished', () => {
    expect(sendsQueued([message('user'), message('assistant')], 10)).toBe(true)
  })

  it('hands it back after a reply you stopped or that failed', () => {
    expect(sendsQueued([message('user'), message('assistant', 'stopped')], 10)).toBe(false)
    expect(sendsQueued([message('user'), message('assistant', 'error')], 10)).toBe(false)
    // Free, yet still streaming: it broke off.
    expect(sendsQueued([message('user'), message('assistant', 'streaming')], 10)).toBe(false)
  })

  it('sends after a Compact, even when the reply before it was stopped', () => {
    expect(sendsQueued([message('user'), message('assistant', 'stopped', 5)], 10)).toBe(true)
    expect(sendsQueued([], 10)).toBe(true)
  })
})
