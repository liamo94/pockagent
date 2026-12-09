import { createAnthropic } from '@ai-sdk/anthropic'
import type { LanguageModelV4Prompt, LanguageModelV4StreamPart } from '@ai-sdk/provider'
import { generateText, streamText, type ModelMessage } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { describe, expect, it } from 'vitest'
import { CACHE_CONTROL, markBreakpoints, withCacheBreakpoints } from './prompt-caching'
import { RequestRecorder } from './recorder'

const reply = { kind: 'reply', chatId: 'chat', messageId: 'reply' } as const
const cached = { anthropic: { cacheControl: CACHE_CONTROL } }

const chat: ModelMessage[] = [
  { role: 'user', content: 'What is a cache?' },
  { role: 'assistant', content: 'Somewhere to keep things you will need again.' },
  { role: 'user', content: 'And a prompt cache?' },
]

function model() {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: new ReadableStream<LanguageModelV4StreamPart>({
        start(controller) {
          controller.enqueue({
            type: 'finish',
            finishReason: { unified: 'stop', raw: 'end_turn' },
            usage: {
              inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
              outputTokens: { total: 0, text: 0, reasoning: 0 },
            },
          })
          controller.close()
        },
      }),
    }),
  })
}

describe('markBreakpoints', () => {
  it('marks the end of the system prompt and the last message', () => {
    const prompt: LanguageModelV4Prompt = [
      { role: 'system', content: 'Be brief.' },
      { role: 'system', content: 'Earlier, you talked about caches.' },
      { role: 'user', content: [{ type: 'text', text: 'Hi' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'Hello' }] },
      { role: 'user', content: [{ type: 'text', text: 'Again' }] },
    ]
    expect(markBreakpoints(prompt).map((m) => m.providerOptions)).toEqual([
      undefined,
      cached,
      undefined,
      undefined,
      cached,
    ])
  })

  it('marks only the last message when there is no system prompt', () => {
    const prompt: LanguageModelV4Prompt = [{ role: 'user', content: [{ type: 'text', text: 'Hi' }] }]
    expect(markBreakpoints(prompt)).toEqual([{ ...prompt[0], providerOptions: cached }])
  })

  it('keeps the options a message already had', () => {
    const prompt: LanguageModelV4Prompt = [
      {
        role: 'user',
        content: [{ type: 'text', text: 'Hi' }],
        providerOptions: { openai: { a: 1 }, anthropic: { b: 2 } },
      },
    ]
    expect(markBreakpoints(prompt)[0]!.providerOptions).toEqual({
      openai: { a: 1 },
      anthropic: { b: 2, cacheControl: CACHE_CONTROL },
    })
  })

  it('marks only the last of a round of tool results, which OpenRouter sends as a message each', () => {
    const result = (id: string) =>
      ({ type: 'tool-result', toolCallId: id, toolName: 'look', output: { type: 'text', value: id } }) as const
    const prompt: LanguageModelV4Prompt = [{ role: 'tool', content: ['a', 'b', 'c', 'd'].map(result) }]
    const [tools] = markBreakpoints(prompt) as [Extract<LanguageModelV4Prompt[number], { role: 'tool' }>]
    expect(tools.providerOptions).toBeUndefined()
    expect(tools.content.map((part) => part.providerOptions)).toEqual([undefined, undefined, undefined, cached])
  })
})

describe('the 1-hour cache', () => {
  it('marks both breakpoints for an hour when Settings says so', () => {
    const prompt: LanguageModelV4Prompt = [
      { role: 'system', content: 'Be brief.' },
      { role: 'user', content: [{ type: 'text', text: 'hi' }] },
    ]
    expect(markBreakpoints(prompt, '1h').map((m) => m.providerOptions)).toEqual([
      { anthropic: { cacheControl: { type: 'ephemeral', ttl: '1h' } } },
      { anthropic: { cacheControl: { type: 'ephemeral', ttl: '1h' } } },
    ])
  })
})

describe('withCacheBreakpoints', () => {
  it('hands the provider the breakpoints on a reply', async () => {
    const inner = model()
    await streamText({ model: withCacheBreakpoints(inner, reply), instructions: 'Be brief.', messages: chat }).text
    const { prompt } = inner.doStreamCalls[0]!
    expect(prompt.map((m) => [m.role, m.providerOptions])).toEqual([
      ['system', cached],
      ['user', undefined],
      ['assistant', undefined],
      ['user', cached],
    ])
  })

  it('leaves a title or a summary alone: nothing will read it back', async () => {
    const inner = model()
    const label = { kind: 'title', chatId: 'chat' } as const
    await streamText({ model: withCacheBreakpoints(inner, label), instructions: 'Name it.', messages: chat }).text
    expect(inner.doStreamCalls[0]!.prompt.every((m) => m.providerOptions === undefined)).toBe(true)
  })

  it('marks a replay, which sends a reply’s chat again and can read what it wrote', async () => {
    const inner = model()
    const label = { kind: 'replay', chatId: 'chat', messageId: 'reply', replays: 'request' } as const
    await streamText({ model: withCacheBreakpoints(inner, label), instructions: 'Be brief.', messages: chat }).text
    expect(inner.doStreamCalls[0]!.prompt.at(-1)!.providerOptions).toEqual(cached)
  })

  it('goes outside the recorder, so the record shows the breakpoints', async () => {
    const recorder = new RequestRecorder(true)
    const ref = { providerId: 'anthropic', modelId: 'claude-test' }
    const recorded = recorder.wrap(model(), { ref, label: reply })
    await streamText({ model: withCacheBreakpoints(recorded, reply), instructions: 'Be brief.', messages: chat }).text
    const { prompt } = recorder.list()[0]!.call as { prompt: LanguageModelV4Prompt }
    expect(prompt[0]!.providerOptions).toEqual(cached)
    expect(prompt.at(-1)!.providerOptions).toEqual(cached)
  })

  it('becomes cache_control in the body Anthropic is sent', async () => {
    let body: { system: unknown[]; messages: { content: unknown[] }[] } | undefined
    const anthropic = createAnthropic({
      apiKey: 'test',
      fetch: async (_url, init) => {
        body = JSON.parse(String(init?.body))
        throw new Error('No network in tests.')
      },
    })
    const call = generateText({
      model: withCacheBreakpoints(anthropic('claude-test'), reply),
      instructions: 'Be brief.',
      messages: chat,
      maxRetries: 0,
    })
    await expect(call).rejects.toThrow()
    expect(body!.system).toEqual([{ type: 'text', text: 'Be brief.', cache_control: { type: 'ephemeral', ttl: '5m' } }])
    expect(body!.messages[0]!.content).toEqual([{ type: 'text', text: 'What is a cache?' }])
    expect(body!.messages.at(-1)!.content).toEqual([
      { type: 'text', text: 'And a prompt cache?', cache_control: { type: 'ephemeral', ttl: '5m' } },
    ])
  })
})
