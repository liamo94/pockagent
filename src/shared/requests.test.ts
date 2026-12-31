import { describe, expect, it } from 'vitest'
import {
  cacheDiagnosisText,
  canReplay,
  describeCall,
  settingInWords,
  wasStopped,
  openingRequest,
  previousRequest,
  recordedInstructions,
  replyOf,
  requestTimings,
  sendsWholeChat,
  streamRows,
} from './requests'
import type { RecordedRequest } from './types'

const request = (patch: Partial<RecordedRequest>): RecordedRequest => ({
  id: 'r',
  label: { kind: 'reply', chatId: 'c', messageId: 'm' },
  model: { providerId: 'anthropic', modelId: 'claude-test' },
  startedAt: 0,
  call: {},
  events: [],
  ...patch,
})

describe('requests', () => {
  it('lays out what was sent: settings, the prompt as parts, and tools', () => {
    const sent = describeCall({
      maxOutputTokens: 1000,
      temperature: undefined,
      prompt: [
        { role: 'system', content: 'Be brief.' },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'What is this?' },
            { type: 'file', mediaType: 'image/png', data: '[2,048 bytes]' },
          ],
        },
        {
          role: 'assistant',
          content: [
            { type: 'reasoning', text: 'Hmm.' },
            // As the AI SDK hands over every reply's text.
            { type: 'text', text: 'A cat.', providerOptions: undefined },
          ],
        },
      ],
      tools: [{ type: 'function', name: 'search', description: 'Searches the web', inputSchema: { type: 'object' } }],
    })
    expect(sent.settings).toEqual([['maxOutputTokens', 1000]])
    expect(sent.messages).toEqual([
      { role: 'system', parts: [{ type: 'text', text: 'Be brief.' }] },
      {
        role: 'user',
        parts: [
          { type: 'text', text: 'What is this?' },
          { type: 'file', detail: { mediaType: 'image/png', data: '[2,048 bytes]' } },
        ],
      },
      {
        role: 'assistant',
        parts: [
          { type: 'reasoning', text: 'Hmm.' },
          { type: 'text', text: 'A cat.' },
        ],
      },
    ])
    expect(sent.tools).toEqual([{ name: 'search', description: 'Searches the web', schema: { type: 'object' } }])
    // A text part with more on it (a cache breakpoint, say) shows all of it.
    expect(
      describeCall({ prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi', providerOptions: { a: 1 } }] }] })
        .messages[0]!.parts,
    ).toEqual([{ type: 'text', detail: { text: 'hi', providerOptions: { a: 1 } } }])
    expect(describeCall(null)).toEqual({ settings: [], messages: [], tools: [] })
  })

  it('shows each stream part, deltas as their text', () => {
    const rows = streamRows(
      request({
        events: [
          { at: 0, part: { type: 'stream-start', warnings: [] } },
          { at: 410, part: { type: 'text-delta', id: '1', delta: 'Hi' } },
          { at: 450, part: { type: 'finish', finishReason: { unified: 'stop' } } },
        ],
      }),
    )
    expect(rows).toEqual([
      { at: 0, type: 'stream-start', detail: { warnings: [] } },
      { at: 410, type: 'text-delta', text: 'Hi' },
      { at: 450, type: 'finish', detail: { finishReason: { unified: 'stop' } } },
    ])
  })

  it('times the first words and how fast the rest came', () => {
    const timed = request({
      events: [
        { at: 0, part: { type: 'stream-start' } },
        { at: 500, part: { type: 'reasoning-delta', delta: 'Hmm' } },
        { at: 900, part: { type: 'text-delta', delta: 'Hi' } },
      ],
      duration: 2500,
      usage: { inputTokens: 10, outputTokens: 100 },
    })
    expect(requestTimings(timed)).toEqual({ firstWords: 500, total: 2500, tokensPerSecond: 50 })
    expect(requestTimings(request({}))).toEqual({ firstWords: null, total: null, tokensPerSecond: null })
  })

  it('opens at the latest request behind a reply, or the newest, and says when a reply wasn’t recorded', () => {
    const requests = [
      request({ id: 'first-try', label: { kind: 'reply', chatId: 'c', messageId: 'm' } }),
      request({ id: 'retry', label: { kind: 'reply', chatId: 'c', messageId: 'm' } }),
      request({ id: 'title', label: { kind: 'title', chatId: 'c' } }),
    ]
    expect(openingRequest(requests, 'm')).toBe('retry')
    expect(openingRequest(requests)).toBe('title')
    expect(openingRequest(requests, 'not-recorded')).toBeNull()
    expect(openingRequest([])).toBeNull()
  })

  it('marks the messages that end with a cache breakpoint', () => {
    const cacheControl = { type: 'ephemeral' }
    const { messages } = describeCall({
      prompt: [
        { role: 'system', content: 'Be brief.', providerOptions: { anthropic: { cacheControl } } },
        { role: 'user', content: 'Hi', providerOptions: { openai: { store: false } } },
      ],
    })
    expect(messages.map((m) => m.breakpoint)).toEqual([true, undefined])
  })

  it('finds the request before, from the same chat, that sent the whole chat', () => {
    const summary = (id: string, kind: 'reply' | 'title' | 'summary', chatId = 'c') => ({
      id,
      label: { kind, chatId },
      model: { providerId: 'anthropic', modelId: 'claude-test' },
      startedAt: 0,
    })
    const requests = [
      summary('first', 'reply'),
      summary('elsewhere', 'reply', 'other'),
      summary('title', 'title'),
      summary('second', 'reply'),
      summary('compact', 'summary'),
    ]
    expect(previousRequest(requests, 'second')?.id).toBe('first')
    expect(previousRequest(requests, 'first')).toBeNull()
    expect(previousRequest(requests, 'compact')).toBeNull() // a summary sends a prompt of its own
    expect(previousRequest(requests, 'gone')).toBeNull()
  })

  it('knows which requests sent the whole chat', () => {
    expect(sendsWholeChat({ kind: 'continue', chatId: 'c', messageId: 'm' })).toBe(true)
    expect(sendsWholeChat({ kind: 'title', chatId: 'c' })).toBe(false)
  })

  it('compares a side question with the reply before it, and a reply with the reply, not the side question', () => {
    const requests = [
      request({ id: 'first', label: { kind: 'reply', chatId: 'c', messageId: 'm1' } }),
      request({ id: 'side', label: { kind: 'btw', chatId: 'c' } }),
      request({ id: 'second', label: { kind: 'reply', chatId: 'c', messageId: 'm2' } }),
    ]
    expect(previousRequest(requests, 'side')?.id).toBe('first')
    expect(previousRequest(requests, 'second')?.id).toBe('first')
  })

  it('compares a replay with the request it replays, and leaves replays out of the chat’s requests', () => {
    const replay = { kind: 'replay', chatId: 'c', messageId: 'm1', replays: 'first' } as const
    const requests = [
      request({ id: 'first', label: { kind: 'reply', chatId: 'c', messageId: 'm1' } }),
      request({ id: 'again', label: replay }),
      request({ id: 'second', label: { kind: 'reply', chatId: 'c', messageId: 'm2' } }),
    ]
    expect(previousRequest(requests, 'again')?.id).toBe('first')
    expect(previousRequest(requests, 'second')?.id).toBe('first')
    // Inspect on the reply opens its own request, not the replay of it.
    expect(openingRequest(requests, 'm1')).toBe('first')
  })

  it('replays a reply’s request, but not a continued one', () => {
    expect(canReplay({ kind: 'reply', chatId: 'c', messageId: 'm' })).toBe(true)
    expect(canReplay({ kind: 'replay', chatId: 'c', messageId: 'm', replays: 'r' })).toBe(true)
    expect(canReplay({ kind: 'continue', chatId: 'c', messageId: 'm' })).toBe(false)
    expect(canReplay({ kind: 'title', chatId: 'c' })).toBe(false)
  })

  it('reads the system prompt a request sent', () => {
    const call = {
      prompt: [
        { role: 'system', content: 'Be brief.' },
        { role: 'user', content: 'Hi' },
      ],
    }
    expect(recordedInstructions(call)).toBe('Be brief.')
    expect(recordedInstructions({ prompt: [{ role: 'user', content: 'Hi' }] })).toBe('')
  })

  it('puts a reply and its thinking back together from the stream, or a result', () => {
    const streamed = request({
      events: [
        { at: 1, part: { type: 'reasoning-delta', id: 'r', delta: 'Think' } },
        { at: 2, part: { type: 'reasoning-delta', id: 'r', delta: 'ing.' } },
        { at: 3, part: { type: 'text-delta', id: 't', delta: 'Hel' } },
        { at: 4, part: { type: 'text-delta', id: 't', delta: 'lo' } },
        { at: 5, part: { type: 'finish' } },
      ],
    })
    expect(replyOf(streamed)).toEqual({ text: 'Hello', reasoning: 'Thinking.' })
    const result = request({
      events: [{ at: 9, part: { type: 'result', content: [{ type: 'text', text: 'A title' }] } }],
    })
    expect(replyOf(result)).toEqual({ text: 'A title', reasoning: '' })
  })
})

describe('cacheDiagnosisText', () => {
  it('puts a cache diagnosis in a few words', () => {
    expect(cacheDiagnosisText(undefined)).toBeNull()
    expect(cacheDiagnosisText({ previousId: null, state: 'first' })).toBeNull()
    expect(cacheDiagnosisText({ previousId: 'm', state: 'matched' })).toBe('Matched the last request')
    expect(
      cacheDiagnosisText({ previousId: 'm', state: 'changed', reason: 'messages_changed', missedTokens: 1200 }),
    ).toBe('An earlier message changed (about 1,200 tokens after it)')
    expect(cacheDiagnosisText({ previousId: 'm', state: 'changed', reason: 'something_new' })).toBe('Something new')
  })
})

describe('settingInWords (12.24)', () => {
  it('puts the AI SDK’s settings in words', () => {
    expect(settingInWords('toolChoice', { type: 'auto' })).toMatchObject({ name: 'Tools', value: 'The model decides' })
    expect(settingInWords('toolChoice', { type: 'tool', toolName: 'look_up' }).value).toBe('Must use look_up')
    expect(settingInWords('includeRawChunks', false)).toMatchObject({
      name: 'Raw stream parts',
      value: 'Not asked for',
    })
    expect(settingInWords('maxOutputTokens', 64000).value).toBe('64,000 tokens')
    expect(settingInWords('reasoning', 'provider-default').value).toBe('The provider’s default')
  })

  it('keeps what it can’t say as JSON, and an unknown key as it is', () => {
    expect(settingInWords('providerOptions', { anthropic: { thinking: 1 } })).toMatchObject({
      name: 'Provider options',
      words: false,
    })
    expect(settingInWords('somethingNew', 2)).toEqual({ name: 'somethingNew', value: '2', words: true })
  })
})

describe('wasStopped (12.24)', () => {
  it('tells a stop from a failure', () => {
    expect(wasStopped('The operation was aborted')).toBe(true)
    expect(wasStopped('This operation was aborted')).toBe(true)
    expect(wasStopped('The operation was aborted due to timeout')).toBe(false)
    expect(wasStopped('Overloaded')).toBe(false)
    expect(wasStopped(undefined)).toBe(false)
  })
})
