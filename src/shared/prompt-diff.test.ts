import { describe, expect, it } from 'vitest'
import { diffPrompts } from './prompt-diff'
import type { RecordedRequest } from './types'

const cached = { anthropic: { cacheControl: { type: 'ephemeral', ttl: '5m' } } }
const system = (text: string, breakpoint = false) => ({
  role: 'system',
  content: text,
  ...(breakpoint ? { providerOptions: cached } : {}),
})
const say = (role: 'user' | 'assistant', text: string, breakpoint = false) => ({
  role,
  content: [{ type: 'text', text }],
  ...(breakpoint ? { providerOptions: cached } : {}),
})

const request = (prompt: unknown[], patch: Partial<RecordedRequest> = {}): RecordedRequest => ({
  id: 'r',
  label: { kind: 'reply', chatId: 'c', messageId: 'm' },
  model: { providerId: 'anthropic', modelId: 'claude-test' },
  startedAt: 0,
  call: { maxOutputTokens: 1000, prompt },
  events: [],
  ...patch,
})

/** Each row as `change role text`, with the markers after it. */
const rows = (previous: RecordedRequest, current: RecordedRequest): string[] =>
  diffPrompts(previous, current).rows.map((r) =>
    [
      r.change,
      r.role,
      'text' in r.parts[0]! ? r.parts[0].text : '',
      r.breakpoint && '[breakpoint]',
      r.matchEnds && '[matches to here]',
      r.cacheReach && '[cache reaches here]',
    ]
      .filter(Boolean)
      .join(' '),
  )

describe('diffPrompts', () => {
  it('shows a new turn added after the same start, and how far the cache can read', () => {
    const first = request([system('Be brief.', true), say('user', 'Hi', true)])
    const second = request([
      system('Be brief.', true),
      say('user', 'Hi'),
      say('assistant', 'Hello'),
      say('user', 'Again', true),
    ])
    expect(rows(first, second)).toEqual([
      'same system Be brief. [breakpoint]',
      // The breakpoint moved on, but what the message says is the same.
      'same user Hi [matches to here] [cache reaches here]',
      'added assistant Hello',
      'added user Again [breakpoint]',
    ])
    expect(diffPrompts(first, second)).toMatchObject({ matching: 2, added: 2, removed: 0, settings: [] })
  })

  it('matches all of a regenerated reply’s request', () => {
    const prompt = [system('Be brief.', true), say('user', 'Hi', true)]
    const diff = diffPrompts(request(prompt), request(prompt))
    expect(diff).toMatchObject({ matching: 2, added: 0, removed: 0 })
  })

  it('stops matching at an edited message, while the rest still lines up', () => {
    const before = request([say('user', 'One'), say('assistant', 'A'), say('user', 'Two'), say('assistant', 'B')])
    const after = request([say('user', 'One'), say('assistant', 'A'), say('user', 'Two, edited')])
    expect(rows(before, after)).toEqual([
      'same user One',
      'same assistant A [matches to here]',
      'removed user Two',
      'removed assistant B',
      'added user Two, edited',
    ])
  })

  it('shows what compaction swapped for a summary: a new system prompt matches nothing', () => {
    const before = request([
      system('Be brief.', true),
      say('user', 'One'),
      say('assistant', 'A'),
      say('user', 'Two', true),
    ])
    const after = request([system('Be brief. <summary>One, A</summary>', true), say('user', 'Two', true)])
    expect(rows(before, after)).toEqual([
      'removed system Be brief.',
      'removed user One',
      'removed assistant A',
      'added system Be brief. <summary>One, A</summary> [breakpoint]',
      'same user Two [breakpoint]',
    ])
    expect(diffPrompts(before, after).matching).toBe(0)
  })

  it('reaches no further than the last request’s breakpoints', () => {
    // OpenAI marks none: the start still matches, but no breakpoint says where its cache ends.
    const before = request([say('user', 'Hi')], { model: { providerId: 'openai', modelId: 'gpt' } })
    const after = request([say('user', 'Hi'), say('assistant', 'Hello'), say('user', 'Again')], {
      model: { providerId: 'openai', modelId: 'gpt' },
    })
    expect(rows(before, after)[0]).toBe('same user Hi [matches to here]')
  })

  it('notes a different model, changed settings and tools', () => {
    const before = request([say('user', 'Hi')])
    const after = request([say('user', 'Hi')], {
      model: { providerId: 'anthropic', modelId: 'claude-other' },
      call: { maxOutputTokens: 2000, prompt: [say('user', 'Hi')], tools: [{ name: 'search' }] },
    })
    expect(diffPrompts(before, after)).toMatchObject({
      modelChanged: true,
      settings: [{ key: 'maxOutputTokens', before: 1000, after: 2000 }],
      tools: { added: ['search'], removed: [] },
    })
  })
})
