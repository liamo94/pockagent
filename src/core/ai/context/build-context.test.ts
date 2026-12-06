import { describe, expect, it } from 'vitest'
import type { Message, MessagePart } from '@shared/types'
import { PROMPTS } from '../prompts'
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
  errorAction: null,
  finishReason: null,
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
  it('starts the system prompt by saying the model can only reply with text, when the chat has no tools', async () => {
    const messages = [message('user', [{ type: 'text', text: 'Is port 5173 free?' }])]
    const toolless = await buildContext({
      messages,
      systemPrompt: 'Be brief.',
      loadAttachment: async () => null,
      noTools: true,
    })
    // First, where it never changes, so the prompt cache still matches after a summary arrives.
    expect(toolless.instructions).toBe(`${PROMPTS.noTools}\n\nBe brief.`)
    expect((await build(messages, 'Be brief.')).instructions).toBe('Be brief.')
  })

  it('sends the latest summary in place of the messages before it', async () => {
    const context = await build(
      [
        message('user', [{ type: 'text', text: 'Old question' }]),
        message('assistant', [{ type: 'text', text: 'Old answer' }]),
        message('summary', [{ type: 'text', text: 'They covered the old question.' }]),
        message('user', [{ type: 'text', text: 'New question' }]),
      ],
      'Be brief.',
    )
    expect(context.instructions).toBe(
      `Be brief.\n\n${PROMPTS.compacted}\n\n<summary>\nThey covered the old question.\n</summary>`,
    )
    expect(context.messages).toEqual([{ role: 'user', content: 'New question' }])
  })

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

  it('leaves out failed replies, even with some text in them', async () => {
    const { messages } = await build([
      message('user', [{ type: 'text', text: 'hi' }]),
      message('assistant', [], { status: 'error', error: 'boom' }),
      message('user', [{ type: 'text', text: 'again' }]),
      message('assistant', [{ type: 'text', text: 'Half an ans' }], { status: 'error', error: 'boom' }),
    ])
    expect(messages).toEqual([
      { role: 'user', content: 'hi' },
      { role: 'user', content: 'again' },
    ])
  })

  it('keeps replies you stopped', async () => {
    const { messages } = await build([
      message('user', [{ type: 'text', text: 'hi' }]),
      message('assistant', [{ type: 'text', text: 'Hel' }], { status: 'stopped' }),
    ])
    expect(messages.at(-1)).toEqual({ role: 'assistant', content: [{ type: 'text', text: 'Hel' }] })
  })
})
