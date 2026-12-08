import { MockLanguageModelV4 } from 'ai/test'
import { describe, expect, it } from 'vitest'
import { anthropic } from './models/providers/anthropic'
import { gemini } from './models/providers/gemini'
import { openai } from './models/providers/openai'
import { countTokens } from './count-tokens'

const context = { instructions: 'Be brief.', messages: [{ role: 'user' as const, content: 'Hi' }] }

/** A fetch that answers the counting endpoint with `count`, and keeps what it was sent. */
function counting(count: number) {
  const sent: { url: string; headers: Headers; body: Record<string, unknown> }[] = []
  const fetch: typeof globalThis.fetch = async (url, init) => {
    sent.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) })
    return new Response(JSON.stringify({ input_tokens: count }), { status: 200 })
  }
  return { fetch, sent }
}

describe('countTokens', () => {
  it('sends Anthropic’s count_tokens what a reply would send, without max_tokens or stream', async () => {
    const { fetch, sent } = counting(14)
    const build = (capture: typeof globalThis.fetch) => anthropic.languageModel('sk-ant-test', 'claude-test', capture)
    expect(await countTokens(build, anthropic.tokenCounter!, context, fetch)).toBe(14)
    expect(sent).toHaveLength(1)
    expect(sent[0]!.url).toBe('https://api.anthropic.com/v1/messages/count_tokens')
    expect(sent[0]!.headers.get('x-api-key')).toBe('sk-ant-test')
    expect(sent[0]!.body).toEqual({
      model: 'claude-test',
      system: [{ type: 'text', text: 'Be brief.' }],
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Hi' }] }],
    })
  })

  it('sends OpenAI’s input_tokens the Responses API body', async () => {
    const { fetch, sent } = counting(9)
    const build = (capture: typeof globalThis.fetch) => openai.languageModel('sk-test', 'gpt-test', capture)
    expect(await countTokens(build, openai.tokenCounter!, context, fetch)).toBe(9)
    expect(sent[0]!.url).toBe('https://api.openai.com/v1/responses/input_tokens')
    expect(sent[0]!.headers.get('authorization')).toBe('Bearer sk-test')
    expect(Object.keys(sent[0]!.body).sort()).toEqual(['input', 'model'])
    expect(sent[0]!.body.model).toBe('gpt-test')
  })

  it('sends Gemini’s countTokens the reply’s request, wrapped as it asks', async () => {
    const sent: { url: string; headers: Headers; body: Record<string, unknown> }[] = []
    const fetch: typeof globalThis.fetch = async (url, init) => {
      sent.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) })
      return new Response(JSON.stringify({ totalTokens: 7 }), { status: 200 })
    }
    const build = (capture: typeof globalThis.fetch) => gemini.languageModel('AIza-test', 'gemini-test', capture)
    expect(await countTokens(build, gemini.tokenCounter!, context, fetch)).toBe(7)
    expect(sent[0]!.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-test:countTokens')
    expect(sent[0]!.headers.get('x-goog-api-key')).toBe('AIza-test')
    expect(sent[0]!.body).toEqual({
      generateContentRequest: {
        model: 'models/gemini-test',
        contents: [{ role: 'user', parts: [{ text: 'Hi' }] }],
        systemInstruction: { parts: [{ text: 'Be brief.' }] },
        generationConfig: expect.any(Object),
      },
    })
  })

  it('throws the provider’s error', async () => {
    const fetch: typeof globalThis.fetch = async () => new Response('{"error":"bad key"}', { status: 401 })
    const build = (capture: typeof globalThis.fetch) => anthropic.languageModel('bad', 'claude-test', capture)
    await expect(countTokens(build, anthropic.tokenCounter!, context, fetch)).rejects.toMatchObject({ statusCode: 401 })
  })

  it('says so when the model never sends a request, rather than counting nothing', async () => {
    // A model that answers without fetching, like one that isn't on the network.
    const offline = () =>
      new MockLanguageModelV4({
        doGenerate: async () => ({
          content: [{ type: 'text', text: 'Hi' }],
          finishReason: { unified: 'stop', raw: 'stop' },
          usage: {
            inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 1, text: 1, reasoning: 0 },
          },
          warnings: [],
        }),
      })
    await expect(countTokens(offline, anthropic.tokenCounter!, context)).rejects.toThrow('no request to count')
  })
})
