import { describe, expect, it } from 'vitest'
import type { CameFrom } from './came-from'
import { pickKey } from './frecency'
import { suggestionsFor } from './suggestions'
import type { SavedPrompt } from './types'

const now = 1_000_000
const chrome: CameFrom = {
  app: { name: 'Chrome', bundleId: 'com.google.Chrome' },
  tab: { url: 'https://example.com', title: 'Example' },
}
const prompt = (id: string, text: string): SavedPrompt => ({ id, name: `Prompt ${id}`, text }) as SavedPrompt
const texts = (s: ReturnType<typeof suggestionsFor>) => s.map((x) => x.text)
const none = { cameFrom: null, clipboard: null, prompts: [], picks: {}, now }

describe('suggestions in an empty chat (10.6)', () => {
  it('suggests nothing when nothing’s on offer', () => {
    expect(suggestionsFor(none)).toEqual([])
  })

  it('offers to summarise a tab or files, attaching them', () => {
    expect(suggestionsFor({ ...none, cameFrom: chrome })).toEqual([
      { text: 'Summarise this page', attach: 'tab' },
      { text: 'What are the key points?', attach: 'tab' },
    ])
    const finder: CameFrom = { app: { name: 'Finder', bundleId: 'com.apple.finder' }, files: ['/a.pdf'] }
    expect(texts(suggestionsFor({ ...none, cameFrom: finder }))).toEqual(['Summarise this file'])
    // Not until macOS lets pockagent read it.
    expect(suggestionsFor({ ...none, cameFrom: { ...chrome, tab: 'ask' } })).toEqual([])
  })

  it('tells copied code from prose, and an image', () => {
    const copied = (preview: string, kind: 'text' | 'image' = 'text') =>
      texts(suggestionsFor({ ...none, clipboard: { kind, preview } }))
    expect(copied('const total = items.reduce((a, b) => a + b, 0)')).toEqual([
      'Explain this code',
      'Find bugs in this code',
    ])
    expect(copied('Their going to the meeting tomorow')).toEqual(['Fix the grammar', 'Translate this into '])
    expect(copied('1280×720', 'image')).toEqual(['What’s in this image?'])
    // The chip showing only the kind: it can't tell.
    expect(copied('')).toEqual(['Explain this'])
  })

  it('mixes in saved prompts that fit, up to four in all, keeping a place for one', () => {
    const prompts = [
      prompt('a', 'Summarise {{clipboard}}'),
      prompt('b', 'Write a haiku'),
      prompt('c', 'Tidy {{clipboard}}'),
    ]
    const picks = { [pickKey.prompt('c')]: { score: 5, at: now } }
    const both = suggestionsFor({
      ...none,
      cameFrom: chrome,
      clipboard: { kind: 'text', preview: 'Hello there' },
      prompts,
      picks,
    })
    expect(both).toHaveLength(4)
    expect(texts(both).slice(0, 3)).toEqual(['Summarise this page', 'What are the key points?', 'Fix the grammar'])
    expect(both[3]).toEqual({ text: 'Prompt c', attach: null, promptId: 'c' })
    // One you've used from this app comes first, even without anything copied.
    const fromApp = { [pickKey.fromApp('com.google.Chrome', 'b')]: { score: 1, at: now } }
    expect(texts(suggestionsFor({ ...none, cameFrom: chrome, prompts, picks: fromApp }))).toEqual([
      'Summarise this page',
      'What are the key points?',
      'Prompt b',
    ])
  })
})
