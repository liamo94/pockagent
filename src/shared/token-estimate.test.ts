import { describe, expect, it } from 'vitest'
import { composerCount, estimateDraft, IMAGE_TOKENS } from './token-estimate'

const bytes = (n: number) => new Uint8Array(n)

describe('estimateDraft', () => {
  it('counts nothing for an empty composer', () => {
    expect(estimateDraft('  ', [])).toBe(0)
  })

  it('counts the text, a little wrapping, images as full-size and text files inlined', () => {
    expect(estimateDraft('x'.repeat(40), [])).toBe(4 + 10)
    const image = { kind: 'image' as const, name: 'a.png', data: bytes(50_000) }
    // 400 bytes, the name and about 20 characters of <file> tag around them.
    const file = { kind: 'text' as const, name: 'a.md', data: bytes(400) }
    expect(estimateDraft('', [image, file])).toBe(4 + IMAGE_TOKENS + Math.ceil(424 / 4))
  })
})

describe('composerCount', () => {
  it('shows the chat and your message against the model’s limit', () => {
    const chat = { tokens: 12_000, limit: 136_000, level: 'ok' as const }
    expect(composerCount({ chat, draft: 500, modelName: 'Sonnet' })).toEqual({
      label: '13K / 136K',
      title: [
        'About 12,500 tokens: the chat (12,000) and your message (500)',
        'Sonnet can read 136,000. Every reply sends all of it again.',
        'An estimate. ⌘K → Chat info says where it goes.',
      ].join('\n'),
      level: 'ok',
    })
  })

  it('warns as your message takes the chat near or over the limit', () => {
    const chat = { tokens: 100_000, limit: 136_000, level: 'ok' as const }
    expect(composerCount({ chat, draft: 10_000, modelName: 'S' })?.level).toBe('near')
    expect(composerCount({ chat, draft: 40_000, modelName: 'S' })?.level).toBe('over')
  })

  it('shows only your message when the model’s limit isn’t known, and nothing when empty', () => {
    expect(composerCount({ chat: null, draft: 200, modelName: 'S' })).toMatchObject({ label: '~200' })
    expect(composerCount({ chat: null, draft: 0, modelName: 'S' })).toBeNull()
  })
})
