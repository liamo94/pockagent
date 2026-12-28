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

  it('never prints the markers the app turns into notes, held back as they stream', () => {
    const lines = new ReplyLines('c1')
    const delta = (index: number, append: string) =>
      lines.read({ type: 'message-delta', chatId: 'c1', messageId: 'r1', seq: 1, update: { index, append } })
    lines.read({
      type: 'message-delta',
      chatId: 'c1',
      messageId: 'r1',
      seq: 0,
      update: { index: 0, part: { type: 'text', text: 'Can’t see it.' } },
    })
    expect(delta(0, '\n\n[[link-pro')).toEqual([])
    expect(delta(0, 'ject: pockagent]]')).toEqual([])
    // Done, the app has taken it out.
    expect(
      lines.read({
        type: 'message-updated',
        message: reply({ parts: [{ type: 'text', text: 'Can’t see it.' }], status: 'complete' }),
      })[0],
    ).toMatchObject({ type: 'done' })
  })

  it('says once when a tool waits for you, and when it’s answered, and how a reply failed', () => {
    const lines = new ReplyLines('c1')
    const tool = (state: string, extra = {}) =>
      reply({
        parts: [
          { type: 'tool', toolCallId: 't1', toolName: 'run_code', input: { code: '1+1' }, state, ...extra } as never,
        ],
      })
    expect(lines.read({ type: 'message-updated', message: tool('awaiting-approval') })).toEqual([
      { type: 'waiting', tool: 'run_code', toolCallId: 't1', summary: 'run_code {"code":"1+1"}', canAnswer: true },
    ])
    expect(lines.read({ type: 'message-updated', message: tool('awaiting-approval') })).toEqual([])
    expect(lines.read({ type: 'message-updated', message: tool('running') })).toEqual([
      { type: 'settled', toolCallId: 't1' },
    ])
    expect(lines.read({ type: 'message-updated', message: tool('done') })).toEqual([])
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

  it('says what a waiting call does, what Always covers, and leaves questions to the app (CLI review)', () => {
    const lines = new ReplyLines('c1')
    const message = reply({
      parts: [
        {
          type: 'tool',
          toolCallId: 'f',
          toolName: 'fetch_page',
          input: {},
          state: 'awaiting-approval',
          summary: 'Read example.com/docs',
          scope: 'example.com',
        } as never,
        { type: 'tool', toolCallId: 'q', toolName: 'AskUserQuestion', input: {}, state: 'awaiting-approval' } as never,
      ],
    })
    expect(lines.read({ type: 'message-updated', message })).toEqual([
      {
        type: 'waiting',
        tool: 'fetch_page',
        toolCallId: 'f',
        summary: 'Read example.com/docs',
        canAnswer: true,
        scope: 'example.com',
      },
      { type: 'waiting', tool: 'AskUserQuestion', toolCallId: 'q', summary: 'AskUserQuestion', canAnswer: false },
    ])
  })

  it('says whether a shaped reply fitted (CLI review)', () => {
    const lines = new ReplyLines('c1')
    const done = reply({ status: 'complete', format: { name: 'S', schema: {}, fits: false } } as never)
    expect(lines.read({ type: 'message-updated', message: done })).toEqual([{ type: 'done', usage: null, fits: false }])
  })

  it('says a reply was stopped, even one added already stopped (CLI review)', () => {
    const lines = new ReplyLines('c1')
    const stopped = reply({ status: 'stopped', parts: [{ type: 'text', text: 'Hal' }] })
    expect(lines.read({ type: 'message-added', message: stopped })).toEqual([
      { type: 'text', text: 'Hal' },
      { type: 'stopped' },
    ])
    // Nothing after the end.
    expect(lines.read({ type: 'message-updated', message: stopped })).toEqual([])
  })

  it('ends when the chat stops running with no reply, with the chat’s own error if there was one (CLI review)', () => {
    const busy = { type: 'statuses' as const, statuses: { c1: { type: 'compacting' as const } } }
    const idle = { type: 'statuses' as const, statuses: {} }
    const lines = new ReplyLines('c1')
    // Quiet before it started isn't the end.
    expect(lines.read(idle)).toEqual([])
    expect(lines.read(busy)).toEqual([{ type: 'activity', text: 'Summarising…' }])
    // Another chat's failure isn't this one's.
    lines.read({ type: 'toast', kind: 'error', message: 'Not this.', chatId: 'c2' })
    lines.read({ type: 'toast', kind: 'error', message: 'Couldn’t make the worktree.', chatId: 'c1' })
    expect(lines.read(idle)).toEqual([{ type: 'error', message: 'Couldn’t make the worktree.' }])
    expect(lines.read(idle)).toEqual([])

    const quiet = new ReplyLines('c1')
    quiet.read(busy)
    expect(quiet.read(idle)).toEqual([{ type: 'error', message: 'The reply stopped before it began.' }])
  })

  it('says what the reply is doing when that changes, and nothing while it writes or waits (CLI review)', () => {
    const lines = new ReplyLines('c1')
    const replying = (status: object) =>
      lines.read({ type: 'statuses', statuses: { c1: { type: 'replying', ...status } } })
    expect(replying({ activity: { type: 'thinking' } })).toEqual([{ type: 'activity', text: 'Thinking…' }])
    expect(replying({ activity: { type: 'thinking' } })).toEqual([])
    expect(replying({ activity: { type: 'tool', name: 'read_file', summary: 'Read package.json' } })).toEqual([
      { type: 'activity', text: 'Read package.json' },
    ])
    expect(replying({ activity: { type: 'writing' } })).toEqual([{ type: 'activity', text: '' }])
    expect(replying({ needsYou: true, activity: { type: 'tool', name: 'run_code' } })).toEqual([])
  })

  it('ends with the reply when it finishes before the chat goes quiet', () => {
    const lines = new ReplyLines('c1')
    expect(lines.read({ type: 'statuses', statuses: { c1: { type: 'replying' } } })).toEqual([
      { type: 'activity', text: 'Replying…' },
    ])
    expect(lines.read({ type: 'message-updated', message: reply({ status: 'complete' }) })).toEqual([
      { type: 'done', usage: null },
    ])
    expect(lines.read({ type: 'statuses', statuses: {} })).toEqual([])
  })

  it('puts the socket in the data folder, or the temp folder when that path is too long', () => {
    expect(socketPath('/Users/me/Library/Application Support/pockagent', '/tmp')).toBe(
      '/Users/me/Library/Application Support/pockagent/pockagent.sock',
    )
    expect(socketPath(`/Users/me/${'x'.repeat(120)}`, '/var/t')).toMatch(/^\/var\/t\/pockagent-[0-9a-f]{12}\.sock$/)
  })
})
