import { describe, expect, it } from 'vitest'
import type { AttachmentMeta, Message } from '@shared/types'
import { isSearched, passagesPerMessage, searchOver, textTokensOf } from '@shared/retrieval'
import { documentTools } from '../tools/documents'
import { buildContext } from './build-context'
import { indexOf, outlineOf, passagesOf, SearchIndex, words } from './retrieval'

const filler = (topic: string, n: number) =>
  Array.from({ length: n }, (_, i) => `The ${topic} section goes on about ordinary matters, line ${i}.`).join(' ')

/** A long contract as a PDF's text: pages, each a few paragraphs, one about the notice period. */
const contract = Array.from({ length: 40 }, (_, i) => {
  const page = i + 1
  const special =
    page === 23 ? '\n\nEither party may end this agreement with ninety days written notice of termination.' : ''
  return `[Page ${page}]\n${filler('general', 12)}${special}\n\n${filler('payment', 10)}`
}).join('\n\n')

describe('passages (9.18)', () => {
  it('cuts text into passages of a few hundred tokens, each knowing its page and heading', () => {
    const passages = passagesOf(contract)
    expect(passages.length).toBeGreaterThanOrEqual(40)
    for (const p of passages) expect(p.text.length).toBeLessThanOrEqual(2700)
    expect(passages[0]).toMatchObject({ number: 1, page: 1 })
    expect(passages.find((p) => p.text.includes('ninety days'))?.page).toBe(23)
    const markdown = `# Guide\n\n${filler('intro', 30)}\n\n## Install\n\n${filler('install', 30)}`
    const sections = passagesOf(markdown).map((p) => p.section)
    expect(sections[0]).toBe('Guide')
    expect(sections.at(-1)).toBe('Install')
  })

  it('cuts a paragraph with no breaks at spaces', () => {
    const passages = passagesOf(filler('one long', 200))
    expect(passages.length).toBeGreaterThan(5)
    expect(
      passages
        .map((p) => p.text)
        .join(' ')
        .split(' ').length,
    ).toBe(filler('one long', 200).split(' ').length)
  })

  it('reads words without case, accents or plurals', () => {
    expect(words('Invoices, CAFÉ and policies: classes 2024s')).toEqual([
      'invoice',
      'cafe',
      'and',
      'policy',
      'class',
      '2024s',
    ])
  })
})

describe('keyword search (BM25)', () => {
  it('finds the passage with the rare words first, wherever it is', () => {
    const index = new SearchIndex(contract)
    const [best] = index.search('termination notice', 3)
    expect(best?.passage.page).toBe(23)
    expect(best?.passage.text).toContain('ninety days')
    // A word every passage has says little; one none has finds nothing.
    expect(index.search('zebra', 3)).toEqual([])
  })

  it('indexes an attachment once while it’s in use', () => {
    expect(indexOf('a1', contract)).toBe(indexOf('a1', contract))
  })

  it('outlines a document by its headings and its start', () => {
    const outline = outlineOf(new SearchIndex(`# Guide\n\nHello there.\n\n## Install\n\n${filler('install', 30)}`))
    expect(outline).toContain('Contents:\n- Guide (passage 1)\n- Install (passage')
    expect(outline).toContain('Start (Passage 1 · Guide):\n# Guide')
  })
})

describe('which documents are searched', () => {
  it('counts a document’s text in tokens and searches past a quarter of the model’s room', () => {
    const over = searchOver({ context: 200_000, output: 64_000 })
    expect(over).toBe(34_000)
    expect(searchOver(undefined)).toBe(Infinity)
    const pdf = { kind: 'pdf' as const, size: 1, pdf: { pages: 300, chars: 600_000, asText: true } }
    expect(textTokensOf(pdf)).toBe(150_000)
    expect(isSearched(pdf, over)).toBe(true)
    expect(isSearched({ ...pdf, sendWhole: true }, over)).toBe(false)
    expect(isSearched({ kind: 'text', size: 100_000 }, over)).toBe(false)
    expect(isSearched({ kind: 'image', size: 10_000_000 }, over)).toBe(false)
    expect(isSearched({ kind: 'page', size: 1, page: { url: '', title: '', words: 30_000 } }, over)).toBe(true)
  })
})

let nextId = 0
const message = (role: Message['role'], text: string, attachments: AttachmentMeta[] = []): Message => ({
  id: `m${nextId++}`,
  chatId: 'c',
  parentId: null,
  role,
  parts: text ? [{ type: 'text', text }] : [],
  model: null,
  status: 'complete',
  error: null,
  errorAction: null,
  finishReason: null,
  reasoning: null,
  branch: null,
  comparedWith: null,
  format: null,
  folder: null,
  attachments,
  usage: null,
  createdAt: 0,
  updatedAt: 0,
  deletedAt: null,
})

const pdf: AttachmentMeta = {
  id: 'contract',
  kind: 'pdf',
  name: 'contract.pdf',
  mediaType: 'application/pdf',
  size: 1,
  pdf: { pages: 40, chars: contract.length, asText: true },
}
const load = async () => ({ mediaType: 'application/pdf', data: new Uint8Array(), text: contract })
const texts = (content: unknown): string[] =>
  typeof content === 'string' ? [content] : (content as { text?: string }[]).map((p) => p.text ?? '')

describe('long documents in a request (9.18)', () => {
  const messages = [
    message('user', 'What does this say about ending it early?', [pdf]),
    message('assistant', 'It allows termination with notice.'),
    message('user', 'And the payment section?'),
  ]

  it('sends a short document whole, as before', async () => {
    const context = await buildContext({
      messages,
      systemPrompt: '',
      loadAttachment: load,
      documents: { over: 1e9, tools: true },
    })
    expect(texts(context.messages[0]!.content)[0]).toContain('ninety days')
  })

  it('with tools, sends the outline and a note on searching it', async () => {
    const context = await buildContext({
      messages,
      systemPrompt: '',
      loadAttachment: load,
      documents: { over: 1000, tools: true },
    })
    const [file, note, question] = texts(context.messages[0]!.content)
    expect(file).toMatch(/^<file name="contract.pdf">\nStart \(Passage 1 · page 1\)/)
    expect(file).not.toContain('ninety days')
    expect(note).toMatch(
      /^\[contract.pdf is too long to send whole \(about \d+K tokens, 40 pages, in \d+ passages\).*search_document.*read_document/,
    )
    expect(question).toBe('What does this say about ending it early?')
    // Later messages go as they are.
    expect(context.messages[2]!.content).toBe('And the payment section?')
  })

  it('without tools, sends each message the passages that match it, the same every time', async () => {
    const build = () =>
      buildContext({ messages, systemPrompt: '', loadAttachment: load, documents: { over: 1000, tools: false } })
    const context = await build()
    const first = texts(context.messages[0]!.content)
    expect(first[1]).toContain('The passages that best match each message are sent with it')
    expect(first[2]).toMatch(/^<file name="contract.pdf" passages="[\d, ]+">\n\[Passage \d+ · page \d+\]/)
    expect(first[2]).toContain('ninety days')
    expect(first.at(-1)).toBe('What does this say about ending it early?')
    const later = texts(context.messages[2]!.content)
    expect(later[0]).toContain('payment section')
    expect(later.at(-1)).toBe('And the payment section?')
    expect(JSON.stringify((await build()).messages)).toBe(JSON.stringify(context.messages))
  })

  it('without tools, sends fewer passages to a small model, shared between its documents (Review)', async () => {
    expect(passagesPerMessage({ context: 8192, output: 2048 })).toBe(1)
    expect(passagesPerMessage({ context: 200_000, output: 64_000 })).toBe(6)
    expect(passagesPerMessage(undefined)).toBe(6)
    const two = [
      { ...pdf, id: 'a', name: 'a.pdf' },
      { ...pdf, id: 'b', name: 'b.pdf' },
    ]
    const context = await buildContext({
      messages: [message('user', 'termination notice payment', two)],
      systemPrompt: '',
      loadAttachment: load,
      documents: { over: 1000, tools: false, passages: 4 },
    })
    const sent = texts(context.messages[0]!.content).filter((t) => t.includes(' passages="'))
    expect(sent.map((t) => /passages="([^"]+)"/.exec(t)![1]!.split(', ').length)).toEqual([2, 2])
  })

  it('sends a document you said to send whole, whole', async () => {
    const context = await buildContext({
      messages: [message('user', 'Hi', [{ ...pdf, sendWhole: true }])],
      systemPrompt: '',
      loadAttachment: load,
      documents: { over: 1000, tools: false },
    })
    expect(texts(context.messages[0]!.content)[0]).toContain('ninety days')
  })
})

describe('search_document and read_document', () => {
  const [search, read] = documentTools({
    documents: async () => [
      { name: 'notes.md', index: new SearchIndex(filler('notes', 20)) },
      { name: 'contract.pdf', index: new SearchIndex(contract) },
    ],
  })
  const run = (tool: typeof search, input: unknown) =>
    tool!.execute(input, { signal: new AbortController().signal }) as Promise<string>

  it('searches a document by name, without asking, and says what it found where', async () => {
    expect(search!.needsApproval).toBe(false)
    const found = await run(search, { document: 'contract', query: 'termination notice' })
    expect(found).toMatch(/^<file name="contract.pdf" passages="[\d, -]+">\n\[Passage \d+ · page 23\]/)
    expect(await run(search, { document: 'contract.pdf', query: 'zebra' })).toMatch(/No passage .* Try others/)
    await expect(run(search, { query: 'x' })).rejects.toThrow('Say which document: “notes.md”, “contract.pdf”.')
    await expect(run(search, { document: 'memo', query: 'x' })).rejects.toThrow('There’s no document called “memo”')
  })

  it('reads passages in order, up to 20 at a time', async () => {
    const two = await run(read, { document: 'contract.pdf', from: 3, to: 4 })
    expect(two).toMatch(/^<file name="contract.pdf" passages="3-4">\n\[Passage 3 · page 3\]/)
    const many = await run(read, { document: 'contract.pdf', from: 1, to: 50 })
    expect(many).toContain('passages="1-20"')
    expect(many).toMatch(/\[Read up to passage 20; ask for 21 onwards to go on\.\]$/)
    await expect(run(read, { document: 'contract.pdf', from: 999 })).rejects.toThrow(/there’s no passage 999/)
  })
})
