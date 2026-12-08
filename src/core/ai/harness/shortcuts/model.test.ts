import { generateText, streamText, type ModelMessage } from 'ai'
import { describe, expect, it, vi } from 'vitest'
import { classifyError } from '../../errors'
import { shortcutError, shortcutPrompt, ShortcutModel } from './model'

const chat: ModelMessage[] = [
  { role: 'user', content: 'Hi' },
  { role: 'assistant', content: 'Hello!' },
  {
    role: 'user',
    content: [
      { type: 'file', data: new Uint8Array([37, 80, 68, 70]), mediaType: 'application/pdf', filename: 'notes.pdf' },
      { type: 'text', text: 'Summarise my notes' },
    ],
  },
]

describe('shortcutPrompt', () => {
  it('sends the instructions, earlier turns and your latest message as one text', async () => {
    const run = vi.fn(async () => 'Done.')
    await generateText({
      model: new ShortcutModel('on-device', 'Ask pockagent', run),
      instructions: 'Be brief.',
      messages: chat,
    })
    const input = (run.mock.calls[0] as unknown[])[1] as string
    expect(input).toBe(
      [
        '<instructions>\nBe brief.\n\nEarlier turns of this conversation are inside <history>. Reply to the latest message, after it.\n</instructions>',
        '<history>\n<user>\nHi\n</user>\n<assistant>\nHello!\n</assistant>\n</history>',
        '[notes.pdf can’t be sent to Apple Intelligence]\nSummarise my notes',
      ].join('\n\n'),
    )
    expect(shortcutPrompt([{ role: 'user', content: [{ type: 'text', text: 'Just this' }] }])).toBe('Just this')
  })
})

describe('ShortcutModel', () => {
  it('runs the shortcut and gives back its whole reply at once, with estimated usage', async () => {
    const run = vi.fn(async () => '  Paris.\n')
    const result = streamText({
      model: new ShortcutModel('on-device', 'Ask pockagent', run),
      prompt: 'Capital of France?',
    })
    expect(await result.text).toBe('Paris.')
    expect(run).toHaveBeenCalledWith('Ask pockagent', 'Capital of France?', undefined)
    expect(await result.usage).toMatchObject({ inputTokens: 5, outputTokens: 2 })
  })

  it('says what went wrong in pockagent’s words', () => {
    const stderr = (text: string) => Object.assign(new Error('Command failed'), { stderr: text })
    expect(
      classifyError(shortcutError('Ask pockagent', stderr('Error: The shortcut “Ask pockagent” couldn’t be found.'))),
    ).toEqual({
      kind: 'model-unavailable',
      message:
        'There’s no shortcut called “Ask pockagent”. Make it as Settings → Apple Intelligence says, then try again.',
    })
    expect(classifyError(shortcutError('x', stderr('The prompt exceeded the context window size.'))).kind).toBe(
      'too-long',
    )
    expect(classifyError(shortcutError('x', stderr('Apple Intelligence is not enabled.'))).kind).toBe('refused')
    expect(classifyError(shortcutError('x', stderr('Something odd\nmore'))).message).toBe('Something odd')
  })
})
