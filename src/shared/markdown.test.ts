import { describe, expect, it } from 'vitest'
import { chatToMarkdown, lastCodeBlock, markdownFileName } from './markdown'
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
