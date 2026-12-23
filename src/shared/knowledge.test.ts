import { describe, expect, it } from 'vitest'
import { knowledgeLine, type KnowledgeStatus } from './knowledge'

const status = (extra: Partial<KnowledgeStatus>): KnowledgeStatus => ({
  folder: '/k',
  state: 'ready',
  files: 12,
  passages: 340,
  unread: 0,
  embedded: 0,
  ...extra,
})

describe('knowledgeLine', () => {
  it('says what’s indexed and how it’s searched', () => {
    expect(knowledgeLine(status({ embedded: 340, model: 'nomic-embed-text' }))).toBe(
      '12 files, 340 passages, searched by meaning and keyword with nomic-embed-text.',
    )
    expect(knowledgeLine(status({ why: 'No embedding model: add a key.', unread: 1, capped: true }))).toBe(
      '12 files, 340 passages, searched by keyword only. No embedding model: add a key. 1 file couldn’t be read. Only the first files are indexed.',
    )
    expect(knowledgeLine(status({ state: 'paused', embedded: 96, model: 'm', why: 'Stopped.' }))).toBe(
      '12 files, 340 passages, 96 passages searched by meaning with m, the rest by keyword. Stopped.',
    )
  })

  it('says what’s happening, and what embedding would cost', () => {
    expect(knowledgeLine(status({ state: 'reading', done: 3, total: 40 }))).toBe('Reading 3 of 40 files…')
    expect(knowledgeLine(status({ state: 'embedding', done: 96, total: 1200 }))).toBe('Embedding 96 of 1,200 passages…')
    expect(
      knowledgeLine(
        status({ state: 'asking', model: 'text-embedding-3-small', provider: 'OpenAI', tokens: 140_000, cost: 0.0028 }),
      ),
    ).toBe(
      '12 files, 340 passages. To search them by meaning, OpenAI’s text-embedding-3-small reads them: about 140K tokens, about $0.0028.',
    )
    expect(knowledgeLine(status({ state: 'asking', model: 'Mock Embed', tokens: 50, cost: 0 }))).toBe(
      '12 files, 340 passages. To search them by meaning, Mock Embed reads them: about 50 tokens, free.',
    )
    expect(knowledgeLine(status({ state: 'failed', why: 'The folder isn’t there.' }))).toBe('The folder isn’t there.')
  })
})
