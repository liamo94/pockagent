import { describe, expect, it } from 'vitest'
import type { Message, MessagePart } from '@shared/types'
import { buildContext } from './build-context'

let nextId = 0
const message = (role: Message['role'], parts: MessagePart[], extra: Partial<Message> = {}): Message => ({
  id: `m${nextId++}`,
  chatId: 'c',
  parentId: null,
  role,
  parts,
  model: null,
  status: 'complete',
  error: null,
  attachments: [],
  usage: null,
  createdAt: 0,
  updatedAt: 0,
  deletedAt: null,
  ...extra,
})

const build = (messages: Message[], systemPrompt = '') =>
  buildContext({ messages, systemPrompt, loadAttachment: async () => null })

describe('buildContext', () => {
  it('sends the system prompt as instructions, and only when there is one', async () => {
    expect((await build([], '  Be brief. ')).instructions).toBe('Be brief.')
    expect((await build([], '   ')).instructions).toBeUndefined()
  })

  it('splits a reply with tool calls into assistant and tool messages, and drops old thinking', async () => {
    const { messages } = await build([
      message('user', [{ type: 'text', text: 'What time is it?' }]),
      message('assistant', [
        { type: 'reasoning', text: 'I should check.' },
        { type: 'text', text: 'Checking.' },
        { type: 'tool', toolCallId: 'c1', toolName: 'time', input: {}, state: 'done', output: '12:00' },
        { type: 'text', text: 'It is noon.' },
      ]),
    ])
    expect(messages).toEqual([
      { role: 'user', content: 'What time is it?' },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'Checking.' },
          { type: 'tool-call', toolCallId: 'c1', toolName: 'time', input: {} },
        ],
      },
      {
        role: 'tool',
        content: [
          { type: 'tool-result', toolCallId: 'c1', toolName: 'time', output: { type: 'text', value: '12:00' } },
        ],
      },
      { role: 'assistant', content: [{ type: 'text', text: 'It is noon.' }] },
    ])
  })

  it('leaves out failed replies with nothing in them', async () => {
    const { messages } = await build([
      message('user', [{ type: 'text', text: 'hi' }]),
      message('assistant', [], { status: 'error', error: 'boom' }),
    ])
    expect(messages).toEqual([{ role: 'user', content: 'hi' }])
  })
})
