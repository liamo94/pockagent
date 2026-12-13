import type { LanguageModelV4StreamPart } from '@ai-sdk/provider'
import { generateText, streamText } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { describe, expect, it } from 'vitest'
import { costOf } from '@shared/pricing'
import type { UsageEntry } from '@shared/types'
import { meterUsage } from './usage-meter'

const ref = { providerId: 'anthropic', modelId: 'claude-test' } as const
const price = { input: 3, output: 15 }
const usage = {
  inputTokens: { total: 12, noCache: 2, cacheRead: 10, cacheWrite: 0 },
  outputTokens: { total: 4, text: 4, reasoning: 0 },
}

function streaming(parts: LanguageModelV4StreamPart[], options: { hang?: boolean } = {}) {
  return new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => ({
      stream: new ReadableStream<LanguageModelV4StreamPart>({
        async start(controller) {
          for (const part of parts) controller.enqueue(part)
          if (options.hang) {
            await new Promise((resolve) => abortSignal?.addEventListener('abort', resolve))
            controller.error(Object.assign(new Error('aborted'), { name: 'AbortError' }))
            return
          }
          controller.close()
        },
      }),
    }),
  })
}

const words: LanguageModelV4StreamPart[] = [
  { type: 'text-start', id: '1' },
  { type: 'text-delta', id: '1', delta: 'Twelve chars' },
]

describe('meterUsage', () => {
  it('logs each call’s usage with its price, what it was for and when', async () => {
    const logged: UsageEntry[] = []
    const label = { kind: 'reply', chatId: 'chat', messageId: 'm' } as const
    const model = meterUsage(
      streaming([...words, { type: 'finish', usage, finishReason: { unified: 'stop', raw: 'end_turn' } }]),
      { ref, label, price },
      (e) => logged.push(e),
      () => 42,
    )
    await streamText({ model, prompt: 'hi' }).text
    expect(logged).toEqual([
      {
        at: 42,
        chatId: 'chat',
        kind: 'reply',
        model: ref,
        usage: { inputTokens: 12, outputTokens: 4, cachedInputTokens: 10, contextTokens: 12, price },
      },
    ])
  })

  it('logs the provider’s web searches with a call, each charged on top of its tokens (9.4)', async () => {
    const logged: UsageEntry[] = []
    const label = { kind: 'reply', chatId: 'chat', messageId: 'm' } as const
    const searched = { ...price, search: 0.01 }
    const model = meterUsage(
      streaming([
        { type: 'tool-call', toolCallId: 's', toolName: 'web_search', input: '{}', providerExecuted: true },
        ...words,
        { type: 'finish', usage, finishReason: { unified: 'stop', raw: 'end_turn' } },
      ]),
      { ref, label, price: searched },
      (e) => logged.push(e),
    )
    await streamText({ model, prompt: 'hi' }).text
    expect(logged[0]!.usage).toMatchObject({ searches: 1, price: searched })
    // 2 uncached + 10 cached at $3 (no cache price), 4 out at $15, and the search's cent.
    expect(costOf(logged[0]!.usage)).toBeCloseTo((12 * 3 + 4 * 15) / 1_000_000 + 0.01)
  })

  it('counts searches the way the provider charges them, from the calls’ input (Review 1)', async () => {
    const logged: UsageEntry[] = []
    const label = { kind: 'reply', chatId: 'chat', messageId: 'm' } as const
    const model = meterUsage(
      streaming([
        {
          type: 'tool-call',
          toolCallId: 's',
          toolName: 'server:GOOGLE_SEARCH_WEB',
          input: '{"queries":["a","b"]}',
          providerExecuted: true,
        },
        ...words,
        { type: 'finish', usage, finishReason: { unified: 'stop', raw: 'stop' } },
      ]),
      { ref, label, price, searchesCharged: (calls) => (calls[0] as { queries: string[] }).queries.length },
      (e) => logged.push(e),
    )
    await streamText({ model, prompt: 'hi' }).text
    expect(logged[0]!.usage).toMatchObject({ searches: 2 })
  })

  it('logs titles too, which nothing else keeps, and a plan’s API-price cost', async () => {
    const logged: UsageEntry[] = []
    const title = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text', text: 'A title' }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage,
        providerMetadata: { plan: { apiCost: 0.01 } },
        warnings: [],
      }),
    })
    const model = meterUsage(title, { ref, label: { kind: 'title', chatId: 'chat' } }, (e) => logged.push(e))
    await generateText({ model, prompt: 'Name it' })
    expect(logged[0]).toMatchObject({ kind: 'title', usage: { inputTokens: 12, apiCost: 0.01 } })
  })

  it('logs a guess for a call stopped after words arrived, and nothing before', async () => {
    const logged: UsageEntry[] = []
    const label = { kind: 'reply', chatId: 'chat' } as const
    const stop = new AbortController()
    const model = meterUsage(streaming(words, { hang: true }), { ref, label }, (e) => logged.push(e))
    const result = streamText({ model, prompt: 'hi', abortSignal: stop.signal })
    for await (const part of result.fullStream) if (part.type === 'text-delta') stop.abort()
    // "hi" (1 + 4 of wrapping) in, "Twelve chars" (3) out.
    expect(logged).toEqual([expect.objectContaining({ usage: { inputTokens: 5, outputTokens: 3, estimated: true } })])

    const silent = meterUsage(streaming([], { hang: true }), { ref, label }, (e) => logged.push(e))
    const quiet = new AbortController()
    const none = streamText({ model: silent, prompt: 'hi', abortSignal: quiet.signal })
    setTimeout(() => quiet.abort(), 10)
    for await (const part of none.fullStream) void part
    expect(logged).toHaveLength(1)
  })
})
