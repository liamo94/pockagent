import { describe, expect, it } from 'vitest'
import { messageActions, stepSelection } from './message-actions'
import type { Message } from './types'

const message = (role: Message['role'], extra: Partial<Message> = {}): Message =>
  ({ role, status: 'complete', parts: [{ type: 'text', text: 'Hi' }], ...extra }) as Message

describe('messageActions', () => {
  const messages = [message('user'), message('assistant'), message('user'), message('assistant')]

  it('edits any of your messages and reruns any reply', () => {
    expect(messages.map((_, i) => messageActions(messages, i, false))).toEqual([
      { canEdit: true, canRegenerate: false, canPaste: false },
      { canEdit: false, canRegenerate: true, canPaste: true },
      { canEdit: true, canRegenerate: false, canPaste: false },
      { canEdit: false, canRegenerate: true, canPaste: true },
    ])
  })

  it('does neither while the chat is busy, but still pastes an earlier reply', () => {
    expect(messageActions(messages, 2, true)).toEqual({ canEdit: false, canRegenerate: false, canPaste: false })
    expect(messageActions(messages, 1, true)).toEqual({ canEdit: false, canRegenerate: false, canPaste: true })
  })

  it('pastes a stopped reply, but not one still coming, one that failed or one with no text', () => {
    const canPaste = (extra: Partial<Message>): boolean =>
      messageActions([message('user'), message('assistant', extra)], 1, false).canPaste
    expect(canPaste({ status: 'stopped' })).toBe(true)
    expect(canPaste({ status: 'streaming' })).toBe(false)
    expect(canPaste({ status: 'error' })).toBe(false)
    expect(canPaste({ parts: [{ type: 'reasoning', text: 'Hmm' }] })).toBe(false)
  })

  it('reruns an earlier reply even when your message is last', () => {
    const waiting = [message('user'), message('assistant'), message('user')]
    expect(messageActions(waiting, 1, false).canRegenerate).toBe(true)
    expect(messageActions(waiting, 2, false).canRegenerate).toBe(false)
    expect(messageActions(waiting, 2, false).canEdit).toBe(true)
  })
})

describe('stepSelection', () => {
  const list = [
    { id: 'u1', role: 'user' },
    { id: 'a1', role: 'assistant' },
    { id: 's1', role: 'summary' },
    { id: 'u2', role: 'user' },
  ] as Message[]

  it('starts at the last message going up, and skips summaries', () => {
    expect(stepSelection(list, null, -1)).toBe('u2')
    expect(stepSelection(list, 'u2', -1)).toBe('a1')
  })

  it('stops at the first message, and goes back to the composer past the last', () => {
    expect(stepSelection(list, 'u1', -1)).toBe('u1')
    expect(stepSelection(list, 'u2', 1)).toBeNull()
    expect(stepSelection(list, null, 1)).toBeNull()
  })

  it('starts again from the end when the selected message is gone', () => {
    expect(stepSelection(list, 'regenerated', -1)).toBe('u2')
  })
})
