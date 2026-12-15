import type { LanguageModelV4StreamPart } from '@ai-sdk/provider'
import { generateText, streamText } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { describe, expect, it, vi } from 'vitest'
import type { CacheDiagnoser, DiagnosisResult } from './cache-diagnosis'
import { RequestRecorder, withoutFiles } from './recorder'

const ref = { providerId: 'anthropic', modelId: 'claude-test' } as const
const label = { kind: 'reply', chatId: 'chat', messageId: 'reply' } as const
const price = { input: 3, output: 15 }
const usage = {
  inputTokens: { total: 12, noCache: 2, cacheRead: 10, cacheWrite: 0 },
  outputTokens: { total: 4, text: 4, reasoning: 0 },
}

function streaming(parts: LanguageModelV4StreamPart[], options: { hang?: boolean } = {}) {
  return new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => ({
      request: { body: { model: 'claude-test', max_tokens: 1000 } },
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

const reply: LanguageModelV4StreamPart[] = [
  { type: 'text-start', id: '1' },
  { type: 'text-delta', id: '1', delta: 'Hi' },
  { type: 'text-end', id: '1' },
  { type: 'finish', usage, finishReason: { unified: 'stop', raw: 'end_turn' } },
]

describe('RequestRecorder', () => {
  it('keeps what cache diagnostics said, and the reply’s id for the next request to compare with', async () => {
    const recorder = new RequestRecorder(true)
    const answer: DiagnosisResult = { messageId: 'msg_1', diagnosis: { previousId: null, state: 'first' } }
    const diagnoser = { next: () => Promise.resolve(answer) } as unknown as CacheDiagnoser
    expect(recorder.lastMessageId('chat', ref)).toBeNull()
    await streamText({
      model: recorder.wrap(streaming(reply), { ref, label, diagnoser }),
      prompt: 'hello',
    }).consumeStream()
    await Promise.resolve()
    expect(recorder.list()[0]).toMatchObject({ messageId: 'msg_1', cacheDiagnosis: { state: 'first' } })
    expect(recorder.lastMessageId('chat', ref)).toBe('msg_1')
    // Another chat, or another model, has nothing to compare with.
    expect(recorder.lastMessageId('other', ref)).toBeNull()
    expect(recorder.lastMessageId('chat', { ...ref, modelId: 'claude-other' })).toBeNull()
  })

  it('compares with the chat’s last reply that has an id, not a replay or a call that failed', async () => {
    const recorder = new RequestRecorder(true)
    const send = async (kind: 'reply' | 'replay', messageId?: string) => {
      const answer: DiagnosisResult = {
        ...(messageId ? { messageId } : {}),
        diagnosis: { previousId: null, state: 'first' },
      }
      const diagnoser = { next: () => Promise.resolve(answer) } as unknown as CacheDiagnoser
      await streamText({
        model: recorder.wrap(streaming(reply), { ref, label: { ...label, kind }, diagnoser }),
        prompt: 'hello',
      }).consumeStream()
      await Promise.resolve()
    }
    await send('reply', 'msg_1')
    await send('replay', 'msg_2')
    await send('reply')
    expect(recorder.lastMessageId('chat', ref)).toBe('msg_1')
  })

  it('stops keeping a reply’s calls when recording is turned off partway through it', async () => {
    const recorder = new RequestRecorder(true)
    const model = recorder.wrap(streaming(reply), { ref, label })
    recorder.setEnabled(false)
    await streamText({ model, prompt: 'hello' }).consumeStream()
    expect(recorder.list()).toEqual([])
  })

  it('records what was sent, the body on the wire, each part with its time, and the usage', async () => {
    const recorder = new RequestRecorder(true)
    const model = recorder.wrap(streaming(reply), { ref, label, price })
    const result = streamText({ model, instructions: 'Be brief.', prompt: 'hello', maxOutputTokens: 1000 })
    expect(await result.text).toBe('Hi')

    const [request] = recorder.list()
    expect(request).toMatchObject({ label, model: ref, body: { model: 'claude-test', max_tokens: 1000 } })
    expect(request!.call).toMatchObject({
      maxOutputTokens: 1000,
      prompt: [
        { role: 'system', content: 'Be brief.' },
        { role: 'user', content: [{ type: 'text', text: 'hello' }] },
      ],
    })
    expect(request!.call).not.toHaveProperty('abortSignal')
    // Our guess at the input, beside the provider's 12: "Be brief." (3 + 4) and "hello" (2 + 4).
    expect(request!.estimate).toBe(13)
    expect(request!.events.map((e) => (e.part as { type: string }).type)).toEqual([
      'text-start',
      'text-delta',
      'text-end',
      'finish',
    ])
    expect(request!.events.every((e) => e.at >= 0)).toBe(true)
    expect(request!.usage).toEqual({
      inputTokens: 12,
      outputTokens: 4,
      cachedInputTokens: 10,
      contextTokens: 12,
      price,
    })
    expect(request!.duration).toBeGreaterThanOrEqual(0)
    expect(request!.error).toBeUndefined()

    // The inspector lists them without what they sent and got back, and fetches one in full.
    // Nor its connection's timing (12.15), which a model that makes no request leaves empty.
    const { call, body, events, connection, ...summary } = request!
    expect(connection).toEqual({})
    expect(recorder.summaries()).toEqual([summary])
    expect([call, body, events].every(Boolean)).toBe(true)
    expect(recorder.get(request!.id)).toBe(request)
    expect(recorder.get('gone')).toBeNull()
  })

  it('says when something changed, so the inspector can update as a reply streams', async () => {
    const changed = vi.fn()
    const recorder = new RequestRecorder(true, changed)
    await streamText({ model: recorder.wrap(streaming(reply), { ref, label }), prompt: 'hi' }).consumeStream()
    // Once when it starts, once per part, and once when it ends.
    expect(changed).toHaveBeenCalledTimes(1 + reply.length + 1)
    recorder.setEnabled(false)
    expect(changed).toHaveBeenCalledTimes(reply.length + 3)
  })

  it('records calls that don’t stream, like titles', async () => {
    const recorder = new RequestRecorder(true)
    const model = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text', text: 'A title' }],
        finishReason: { unified: 'stop', raw: 'end_turn' },
        usage,
        warnings: [],
      }),
    })
    await generateText({
      model: recorder.wrap(model, { ref, label: { kind: 'title', chatId: 'chat' } }),
      prompt: 'name it',
    })
    const [request] = recorder.list()
    expect(request!.events).toHaveLength(1)
    expect(request!.events[0]!.part).toMatchObject({ type: 'result', content: [{ type: 'text', text: 'A title' }] })
    expect(request!.usage).toEqual({ inputTokens: 12, outputTokens: 4, cachedInputTokens: 10, contextTokens: 12 })
  })

  it('keeps what OpenRouter billed, streamed or not, which the cache’s prices alone can’t tell (7.9)', async () => {
    const recorder = new RequestRecorder(true)
    const providerMetadata = { openrouter: { usage: { cost: 0.00038 } } }
    const titler = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text', text: 'A title' }],
        finishReason: { unified: 'stop', raw: 'end_turn' },
        usage,
        providerMetadata,
        warnings: [],
      }),
    })
    const billed = reply.map((part) => (part.type === 'finish' ? { ...part, providerMetadata } : part))
    await streamText({ model: recorder.wrap(streaming(billed), { ref, label, price }), prompt: 'hi' }).consumeStream()
    await generateText({
      model: recorder.wrap(titler, { ref, label: { kind: 'title', chatId: 'chat' } }),
      prompt: 'hi',
    })
    expect(recorder.list().map((r) => r.usage?.billed)).toEqual([0.00038, 0.00038])
  })

  it('says when a request was stopped or failed', async () => {
    const recorder = new RequestRecorder(true)
    const controller = new AbortController()
    const stopped = streamText({
      model: recorder.wrap(streaming(reply.slice(0, 2), { hang: true }), { ref, label }),
      prompt: 'hi',
      abortSignal: controller.signal,
    })
    for await (const part of stopped.fullStream) if (part.type === 'text-delta') controller.abort()
    expect(recorder.list()[0]!.error).toBe('Stopped.')

    const failing = new MockLanguageModelV4({
      doStream: async () => {
        throw new Error('Overloaded')
      },
    })
    const failed = streamText({
      model: recorder.wrap(failing, { ref, label }),
      prompt: 'hi',
      maxRetries: 0,
      onError: () => {},
    })
    await failed.consumeStream()
    expect(recorder.list()[1]!.error).toBe('Overloaded')

    // A stream that breaks partway, like a dropped connection, says why rather than "Stopped."
    const dropping = new MockLanguageModelV4({
      doStream: async () => ({
        stream: new ReadableStream<LanguageModelV4StreamPart>({
          start(controller) {
            controller.enqueue({ type: 'text-start', id: '1' })
            controller.enqueue({ type: 'text-delta', id: '1', delta: 'Hi' })
            setTimeout(() => controller.error(new TypeError('terminated')), 5)
          },
        }),
      }),
    })
    const dropped = streamText({
      model: recorder.wrap(dropping, { ref, label }),
      prompt: 'hi',
      maxRetries: 0,
      onError: () => {},
    })
    await dropped.consumeStream()
    expect(recorder.list()[2]).toMatchObject({ error: 'terminated', duration: expect.any(Number) })
  })

  it('records nothing while off, forgets everything when turned off, and keeps only the last 50', async () => {
    const plain = streaming(reply)
    const recorder = new RequestRecorder(false)
    expect(recorder.wrap(plain, { ref, label })).toBe(plain)

    recorder.setEnabled(true)
    for (let i = 0; i < 52; i++) {
      await streamText({ model: recorder.wrap(streaming(reply), { ref, label }), prompt: `${i}` }).consumeStream()
    }
    expect(recorder.list()).toHaveLength(50)
    expect(recorder.list()[0]!.call).toMatchObject({ prompt: [{ content: [{ text: '2' }] }] })

    recorder.setEnabled(false)
    expect(recorder.list()).toEqual([])
  })

  it('keeps dates as the time they stand for', () => {
    expect(withoutFiles({ type: 'response-metadata', timestamp: new Date(0) })).toEqual({
      type: 'response-metadata',
      timestamp: '1970-01-01T00:00:00.000Z',
    })
  })

  it('leaves images and files out, named by their size', () => {
    const image = 'A'.repeat(800)
    expect(
      withoutFiles({
        bytes: new Uint8Array(2048),
        dataUrl: `data:image/png;base64,${image}`,
        base64: image,
        text: 'An ordinary sentence.',
        error: new Error('boom'),
        nested: [{ data: new Uint8Array(3) }],
      }),
    ).toEqual({
      bytes: '[2,048 bytes]',
      dataUrl: '[base64, 600 bytes]',
      base64: '[base64, 600 bytes]',
      text: 'An ordinary sentence.',
      error: 'boom',
      nested: [{ data: '[3 bytes]' }],
    })
  })
})
