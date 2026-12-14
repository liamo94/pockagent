import { describe, expect, it } from 'vitest'
import type { Message } from '@shared/types'
import { ReplyLines } from './reply-lines'
import { socketPath } from './socket'

const reply = (patch: Partial<Message>): Message =>
  ({
    id: 'r1',
    chatId: 'c1',
    role: 'assistant',
    parts: [],
    status: 'streaming',
    error: null,
    usage: null,
    ...patch,
  }) as Message

describe('what the command line prints (10.8)', () => {
  it('prints the reply’s text as it grows, not its thinking, then the end', () => {
    const lines = new ReplyLines('c1')
    const delta = (index: number, append: string) =>
      lines.read({ type: 'message-delta', chatId: 'c1', messageId: 'r1', seq: 1, update: { index, append } })
    expect(
      lines.read({
        type: 'message-delta',
        chatId: 'c1',
        messageId: 'r1',
        seq: 0,
        update: { index: 0, part: { type: 'reasoning', text: 'hm' } },
      }),
    ).toEqual([])
    lines.read({
      type: 'message-delta',
      chatId: 'c1',
      messageId: 'r1',
      seq: 1,
      update: { index: 1, part: { type: 'text', text: 'Hel' } },
    })
    expect(delta(1, 'lo')).toEqual([{ type: 'text', text: 'lo' }])
    // Another chat's events, or a second reply, aren't this one's.
    expect(
      lines.read({ type: 'message-delta', chatId: 'c2', messageId: 'x', seq: 1, update: { index: 0, append: 'no' } }),
    ).toEqual([])
    const done = reply({
      status: 'complete',
      parts: [
        { type: 'reasoning', text: 'hm' },
        { type: 'text', text: 'Hello.' },
      ],
      usage: { inputTokens: 10, outputTokens: 3 } as Message['usage'],
    })
    expect(lines.read({ type: 'message-updated', message: done })).toEqual([
      { type: 'text', text: '.' },
      { type: 'done', usage: { inputTokens: 10, outputTokens: 3, cost: null } },
    ])
  })

  it('says once when a tool waits for you, and how a reply failed', () => {
    const lines = new ReplyLines('c1')
    const waiting = reply({
      parts: [{ type: 'tool', toolCallId: 't1', toolName: 'run_code', input: {}, state: 'awaiting-approval' } as never],
    })
    expect(lines.read({ type: 'message-updated', message: waiting })).toEqual([{ type: 'waiting', tool: 'run_code' }])
    expect(lines.read({ type: 'message-updated', message: waiting })).toEqual([])
    expect(
      lines.read({ type: 'message-updated', message: reply({ status: 'error', error: 'Rate limited.' }) }),
    ).toEqual([{ type: 'error', message: 'Rate limited.' }])
  })

  it('follows only a reply made after the request, not an earlier one that changes (end-of-phase review)', () => {
    const lines = new ReplyLines('c1', 100)
    const earlier = reply({ id: 'old', status: 'complete', createdAt: 50, parts: [{ type: 'text', text: 'Old.' }] })
    expect(lines.read({ type: 'message-updated', message: earlier })).toEqual([])
    const now = reply({ id: 'new', status: 'complete', createdAt: 150, parts: [{ type: 'text', text: 'New.' }] })
    expect(lines.read({ type: 'message-updated', message: now })).toEqual([
      { type: 'text', text: 'New.' },
      { type: 'done', usage: null },
    ])
  })

  it('puts the socket in the data folder, or the temp folder when that path is too long', () => {
    expect(socketPath('/Users/me/Library/Application Support/pockagent', '/tmp')).toBe(
      '/Users/me/Library/Application Support/pockagent/pockagent.sock',
    )
    expect(socketPath(`/Users/me/${'x'.repeat(120)}`, '/var/t')).toMatch(/^\/var\/t\/pockagent-[0-9a-f]{12}\.sock$/)
  })
})
