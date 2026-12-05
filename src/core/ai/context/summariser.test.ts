import { describe, expect, it } from 'vitest'
import type { ModelMessage } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import type { ModelInfo } from '@shared/types'
import type { ProviderRegistry } from '../models/registry'
import { PROMPTS } from '../prompts'
import { pickSummaryModel, Summariser, transcript } from './summariser'

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
}

const replying = (text: string) =>
  new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: 'text', text }],
      finishReason: { unified: 'stop', raw: 'stop' },
      usage,
      warnings: [],
    }),
  })

const opus = { providerId: 'anthropic', modelId: 'claude-opus' } as const
const haiku = { providerId: 'anthropic', modelId: 'claude-haiku' } as const
const models: ModelInfo[] = [
  { ...opus, name: 'Opus', limits: { context: 100_000 } },
  { ...haiku, name: 'Haiku', limits: { context: 1000 } },
]

const chat: ModelMessage[] = [
  { role: 'user', content: 'Which port does the dev server use?' },
  { role: 'assistant', content: [{ type: 'text', text: 'Port 5173, unless you set PORT.' }] },
]

function setup(reply = 'The user asked about the dev server port: 5173.') {
  const small = replying(reply)
  const big = replying('From the big model.')
  const providers = {
    models: async () => models,
    languageModel: async (ref: { modelId: string }) => (ref.modelId === haiku.modelId ? small : big),
  } as unknown as ProviderRegistry
  return { summariser: new Summariser(providers), small, big }
}

describe('transcript', () => {
  it('writes the conversation out as text, with stand-ins for images and tools', () => {
    const text = transcript([
      {
        role: 'user',
        content: [
          { type: 'file', data: new Uint8Array(), mediaType: 'image/png' },
          { type: 'text', text: 'What is this?' },
        ],
      },
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'Hidden thoughts.' },
          { type: 'text', text: 'Let me check.' },
          { type: 'tool-call', toolCallId: 't1', toolName: 'lookup', input: { q: 'cat' } },
        ],
      },
      {
        role: 'tool',
        content: [
          { type: 'tool-result', toolCallId: 't1', toolName: 'lookup', output: { type: 'text', value: 'a cat' } },
        ],
      },
    ])
    expect(text).toBe(
      [
        '<conversation>',
        'User: [an image]\nWhat is this?',
        '',
        'Assistant: Let me check.\n[used the lookup tool: {"q":"cat"}]',
        '',
        'Tool: [lookup returned: a cat]',
        '</conversation>',
      ].join('\n'),
    )
  })

  it('puts an earlier summary first', () => {
    expect(transcript(chat, 'They set up the project.')).toMatch(
      /^<earlier_summary>\nThey set up the project.\n<\/earlier_summary>\n\n<conversation>\nUser: Which port/,
    )
  })

  it('leaves out turns from the middle to fit, keeping the first and the newest', () => {
    const long: ModelMessage[] = [
      { role: 'user', content: 'Goal: ship v2.' },
      { role: 'assistant', content: [{ type: 'text', text: 'a'.repeat(200) }] },
      ...chat,
    ]
    const text = transcript(long, undefined, 200)
    expect(text.length).toBeLessThanOrEqual(200)
    expect(text).toMatch(/^<conversation>\nUser: Goal: ship v2.\n\n\[Some messages were left out here to fit.\]/)
    expect(text).not.toContain('aaaa')
    expect(text).toContain('Assistant: Port 5173')
  })

  it('leaves out the oldest turns after an earlier summary, which covers the start', () => {
    const text = transcript(chat, 'They set up the project.', 200)
    expect(text.length).toBeLessThanOrEqual(200)
    expect(text).toContain('<conversation>\n[Some messages were left out here to fit.]')
    expect(text).not.toContain('Which port')
  })

  it('keeps the end of a single turn that is too long by itself', () => {
    const text = transcript([{ role: 'user', content: `${'a'.repeat(500)}THE END` }], undefined, 150)
    expect(text.length).toBeLessThanOrEqual(150)
    expect(text).toContain('THE END\n</conversation>')
  })
})

describe('pickSummaryModel', () => {
  it('uses the small model when the transcript fits it', () => {
    expect(pickSummaryModel(models, opus, 100)).toEqual({ model: haiku, room: 1000 })
  })

  it('uses the chat model when it has more room', () => {
    expect(pickSummaryModel(models, opus, 5000)).toEqual({ model: opus, room: 100_000 })
  })

  it('treats a model with no known limit as having room', () => {
    const bare = models.map((m) => ({ ...m, limits: undefined }))
    expect(pickSummaryModel(bare, opus, 5000).model).toEqual(haiku)
  })
})

describe('Summariser', () => {
  it('sends the transcript to the small model with the summary prompt', async () => {
    const { summariser, small } = setup('  The user asked about the dev server port: 5173.\n')
    const summary = await summariser.summarise({ chatId: 'c', chatModel: opus, messages: chat })

    expect(summary).toEqual({
      text: 'The user asked about the dev server port: 5173.',
      model: haiku,
      usage: { inputTokens: 1, outputTokens: 1, contextTokens: 1 },
    })
    const prompt = small.doGenerateCalls[0]!.prompt
    expect(prompt[0]).toEqual({ role: 'system', content: PROMPTS.summary })
    expect(JSON.stringify(prompt[1])).toContain('User: Which port does the dev server use?')
  })

  it('moves to the chat model when the chat is too long for the small one', async () => {
    const { summariser, small } = setup()
    const long: ModelMessage[] = [{ role: 'user', content: 'word '.repeat(2000) }]
    expect(await summariser.summarise({ chatId: 'c', chatModel: opus, messages: long })).toMatchObject({
      text: 'From the big model.',
      model: opus,
    })
    expect(small.doGenerateCalls).toHaveLength(0)
  })

  it('fails when the summary comes back empty', async () => {
    const { summariser } = setup('   ')
    await expect(summariser.summarise({ chatId: 'c', chatModel: opus, messages: chat })).rejects.toThrow('empty')
  })
})
