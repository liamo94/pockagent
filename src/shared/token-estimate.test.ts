import { describe, expect, it } from 'vitest'
import { composerCount, estimateDraft, IMAGE_TOKENS, SEARCHED_TOKENS } from './token-estimate'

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
    // A model that prices images its own way (Apple's, 9.23).
    expect(estimateDraft('', [image], undefined, true, Infinity, 160)).toBe(4 + 160)
  })

  it('counts a document too long to send whole as its outline, since it’s searched (9.18)', () => {
    const book = { kind: 'text' as const, name: 'book.txt', data: bytes(400_000) }
    const tree = { kind: 'folder' as const, name: 'src', data: bytes(400_000) }
    expect(estimateDraft('', [book], undefined, false, 34_000)).toBe(4 + SEARCHED_TOKENS)
    expect(estimateDraft('', [book])).toBe(4 + Math.ceil(400_028 / 4))
    // A folder's tree isn't a document: it goes whole.
    expect(estimateDraft('', [tree], undefined, false, 34_000)).toBe(4 + Math.ceil(400_023 / 4))
  })

  it('counts a Word or PowerPoint file’s pictures for a model that sees, up to a file’s cap (8.10)', () => {
    const picture = (i: number) => ({ at: 0, path: `ppt/media/image${i}.png` })
    const pictures = [...Array.from({ length: 25 }, (_, i) => picture(i)), { ...picture(99), unreadable: 'EMF' }]
    const deck = {
      kind: 'document' as const,
      name: 'deck.pptx',
      data: bytes(10),
      document: { format: 'powerpoint' as const, chars: 380, words: 60, parts: 3, pictures },
    }
    const text = 4 + Math.ceil((380 + 'deck.pptx'.length + 20) / 4)
    expect(estimateDraft('', [deck])).toBe(text)
    expect(estimateDraft('', [deck], undefined, true)).toBe(text + 20 * IMAGE_TOKENS)
    expect(estimateDraft('', [{ ...deck, noPictures: true }], undefined, true)).toBe(text)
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
