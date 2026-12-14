import { describe, expect, it } from 'vitest'
import { chatToMarkdown, lastCodeBlock, markdownFileName, partOfChat, readChatPart } from './markdown'
import type { Message } from './types'

const message = (role: Message['role'], text: string, extra: Partial<Message> = {}): Message =>
  ({ role, parts: text ? [{ type: 'text', text }] : [], attachments: [], model: null, ...extra }) as Message

describe('chatToMarkdown', () => {
  it('writes the title, then each message under who wrote it', () => {
    const markdown = chatToMarkdown(
      { title: 'Regex help' },
      [
        message('user', 'How do I match a date?', {
          attachments: [{ id: 'a', kind: 'image', name: 'shot.png', mediaType: 'image/png', size: 1 }],
        }),
        message('summary', 'Earlier: dates'),
        message('assistant', 'Use `\\d{4}-\\d{2}-\\d{2}`.', {
          model: { providerId: 'anthropic', modelId: 'claude-x' },
        }),
        message('assistant', ''),
      ],
      () => 'Claude X',
    )
    expect(markdown).toBe(
      [
        '# Regex help',
        '## You',
        '_Attached: shot.png_',
        'How do I match a date?',
        '## Claude X',
        'Use `\\d{4}-\\d{2}-\\d{2}`.',
      ].join('\n\n') + '\n',
    )
  })

  it('puts what you sent while a reply worked (9.5) between its text, as yours', () => {
    const steered = message('assistant', '', {
      parts: [
        { type: 'text', text: 'Looking at the files.' },
        { type: 'steer', text: 'Only the tests, please' },
        { type: 'text', text: 'The tests pass.' },
      ],
    })
    expect(chatToMarkdown({ title: 'Tests' }, [message('user', 'Check it'), steered])).toBe(
      [
        '# Tests',
        '## You',
        'Check it',
        '## Assistant',
        'Looking at the files.',
        '## You',
        'Only the tests, please',
        '## Assistant',
        'The tests pass.',
      ].join('\n\n') + '\n',
    )
  })
})

describe('lastCodeBlock', () => {
  it('finds the last fenced block, without its fences or language', () => {
    const reply = 'First:\n\n```js\nconst a = 1\n```\n\nThen:\n\n~~~python\nprint("hi")\nprint("bye")\n~~~\n'
    expect(lastCodeBlock(reply)).toBe('print("hi")\nprint("bye")')
  })

  it('keeps shorter fences inside a longer one', () => {
    expect(lastCodeBlock('````md\n```js\nx\n```\n````')).toBe('```js\nx\n```')
  })

  it('is null without a closed block', () => {
    expect(lastCodeBlock('Just text with `inline` code.')).toBeNull()
    expect(lastCodeBlock('```js\nstill streaming')).toBeNull()
  })
})

describe('markdownFileName', () => {
  it('keeps the title, without characters a file name trips on', () => {
    expect(markdownFileName('Regex help')).toBe('Regex help.md')
    expect(markdownFileName('a/b: "c"?')).toBe('a b c.md')
    expect(markdownFileName('.hidden')).toBe('hidden.md')
    expect(markdownFileName('  ')).toBe('Untitled.md')
    expect(markdownFileName('x'.repeat(300))).toBe(`${'x'.repeat(100)}.md`)
  })
})

describe('partOfChat (11.10)', () => {
  const chat = [
    message('user', 'First question', { id: 'q1' }),
    message('assistant', 'First answer', { id: 'a1' }),
    message('summary', 'Earlier', { id: 's' }),
    message('user', 'Second question', { id: 'q2' }),
    message('assistant', 'Second answer', { id: 'a2' }),
  ]
  const ids = (part: Parameters<typeof partOfChat>[1]) => partOfChat(chat, part)?.map((m) => m.id) ?? null

  it('takes a reply alone, or with the question it answers', () => {
    expect(ids({ kind: 'message', messageId: 'a2', question: false })).toEqual(['a2'])
    expect(ids({ kind: 'message', messageId: 'a2', question: true })).toEqual(['q2', 'a2'])
    // A message of yours has no question to take.
    expect(ids({ kind: 'message', messageId: 'q2', question: true })).toEqual(['q2'])
  })

  it('takes everything from a message on, or the whole chat', () => {
    expect(ids({ kind: 'from', messageId: 'a1' })).toEqual(['a1', 's', 'q2', 'a2'])
    expect(ids({ kind: 'whole' })).toHaveLength(5)
  })

  it('says when the message is gone', () => {
    expect(ids({ kind: 'from', messageId: 'nope' })).toBeNull()
  })

  it('reads what the window sent, anything odd as the whole chat', () => {
    expect(readChatPart({ kind: 'message', messageId: 'a1', question: 1 })).toEqual({
      kind: 'message',
      messageId: 'a1',
      question: false,
    })
    expect(readChatPart({ kind: 'from', messageId: 'a1' })).toEqual({ kind: 'from', messageId: 'a1' })
    expect(readChatPart({ kind: 'from' })).toEqual({ kind: 'whole' })
    expect(readChatPart(undefined)).toEqual({ kind: 'whole' })
  })
})
