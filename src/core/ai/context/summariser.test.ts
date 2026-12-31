import { describe, expect, it } from 'vitest'
import type { ModelMessage } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import type { ModelInfo } from '@shared/types'
import type { ProviderRegistry } from '../models/registry'
import { PROMPTS } from '../prompts'
import { chunkMessages, keepLine, Summariser, transcript } from './summariser'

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
    listedModels: async () => models,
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

describe('chunkMessages', () => {
  const turn = (n: number): ModelMessage => ({ role: 'user', content: `${n} ${'x'.repeat(990)}` })

  it('keeps a chat that fits as one run', () => {
    expect(chunkMessages(chat, 10_000)).toEqual([chat])
    expect(chunkMessages([], 10_000)).toEqual([[]])
  })

  it('splits a long chat into runs that each fit, in order', () => {
    const runs = chunkMessages(
      Array.from({ length: 10 }, (_, i) => turn(i)),
      3500,
    )
    expect(runs.map((run) => run.length)).toEqual([3, 3, 3, 1])
    expect(runs.flat().map((m) => (m.content as string).split(' ')[0])).toEqual(
      Array.from({ length: 10 }, (_, i) => String(i)),
    )
  })

  it('gives a message too long on its own a run of its own', () => {
    const long: ModelMessage = { role: 'user', content: 'y'.repeat(9000) }
    expect(chunkMessages([turn(1), long, turn(2)], 3000).map((run) => run.length)).toEqual([1, 1, 1])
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

  it('asks a small model that thinks for the least thinking', async () => {
    const small = replying('A summary.')
    const thinking = models.map((m) => (m.modelId === haiku.modelId ? { ...m, capabilities: { reasoning: true } } : m))
    const providers = {
      models: async () => thinking,
      listedModels: async () => thinking,
      languageModel: async () => small,
    } as unknown as ProviderRegistry
    await new Summariser(providers).summarise({ chatId: 'c', chatModel: opus, messages: chat })
    expect(small.doGenerateCalls[0]!.reasoning).toBe('none')
  })

  it('reads a chat too long for the small model in chunks, each folding in the summary so far', async () => {
    const { summariser, small, big } = setup()
    const long: ModelMessage[] = Array.from({ length: 12 }, (_, i) => ({
      role: i % 2 ? 'assistant' : 'user',
      content: `Turn ${i}: ${'word '.repeat(150)}`,
    }))
    const summary = await summariser.summarise({ chatId: 'c', chatModel: opus, messages: long, previous: 'Before.' })
    expect(summary.model).toEqual(haiku)
    expect(big.doGenerateCalls).toHaveLength(0)
    const calls = small.doGenerateCalls.map((c) => JSON.stringify(c.prompt))
    expect(calls.length).toBeGreaterThan(1)
    // The first chunk folds in the summary it was given; each later one, the summary so far.
    expect(calls[0]).toContain('Before.')
    expect(calls[1]).toContain('<earlier_summary>')
    expect(calls[1]).toContain('dev server port')
    expect(calls.join('')).toContain('Turn 11')
    expect(summary.usage).toEqual({
      inputTokens: calls.length,
      outputTokens: calls.length,
      contextTokens: 1,
      promptTokens: 1,
    })
  })

  it('writes a recap of where you left off with its own prompt and label', async () => {
    const labels: unknown[] = []
    const small = replying('You were checking the dev server port.')
    const providers = {
      models: async () => models,
      listedModels: async () => models,
      languageModel: async (_ref: unknown, label: unknown) => (labels.push(label), small),
    } as unknown as ProviderRegistry
    const recap = await new Summariser(providers).summarise({
      chatId: 'c',
      chatModel: opus,
      messages: chat,
      recap: true,
    })
    expect(recap.text).toBe('You were checking the dev server port.')
    expect(small.doGenerateCalls[0]!.prompt[0]).toEqual({ role: 'system', content: PROMPTS.recap })
    expect(labels).toEqual([{ kind: 'recap', chatId: 'c' }])
  })

  it('adds what you asked it to keep (/compact the port) after its instructions', async () => {
    const { summariser, small } = setup()
    await summariser.summarise({ chatId: 'c', chatModel: opus, messages: chat, keep: 'the port number' })
    expect(small.doGenerateCalls[0]!.prompt[0]).toEqual({
      role: 'system',
      content: `${PROMPTS.summary}\n\n${keepLine('the port number')}`,
    })
    expect(keepLine('x')).toContain('keep this in particular, in full detail: x')
  })

  it('fails when the summary comes back empty', async () => {
    const { summariser } = setup('   ')
    await expect(summariser.summarise({ chatId: 'c', chatModel: opus, messages: chat })).rejects.toThrow('empty')
  })
})
