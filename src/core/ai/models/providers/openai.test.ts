import type { LanguageModelV4CallOptions } from '@ai-sdk/provider'
import { generateText, jsonSchema, Output } from 'ai'
import { describe, expect, it, vi } from 'vitest'
import { embedTexts } from '../../embeddings'
import { openai, strictWhenItCan } from './openai'

describe('strictWhenItCan', () => {
  const asking = (schema: Record<string, unknown>) =>
    ({ prompt: [], responseFormat: { type: 'json', schema } }) as LanguageModelV4CallOptions

  it('turns strict mode off for a schema of your own that isn’t strict, and only then', () => {
    const loose = { type: 'object', properties: { title: { type: 'string' } } }
    expect(strictWhenItCan(asking(loose)).providerOptions).toEqual({ openai: { strictJsonSchema: false } })
    const strict = { ...loose, required: ['title'], additionalProperties: false }
    expect(strictWhenItCan(asking(strict))).toEqual(asking(strict))
    expect(strictWhenItCan({ prompt: [] } as LanguageModelV4CallOptions)).toEqual({ prompt: [] })
  })
  it('reaches the request OpenAI is sent', async () => {
    const bodies: { text?: { format?: { strict?: boolean } } }[] = []
    const fetch: typeof globalThis.fetch = async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)))
      return new Response('{"error":{"message":"stop here"}}', { status: 400 })
    }
    const send = (schema: Record<string, unknown>) =>
      generateText({
        model: openai.languageModel('sk-test', 'gpt-test', fetch),
        prompt: 'Lunch',
        maxRetries: 0,
        output: Output.object({ schema: jsonSchema(schema) }),
      }).catch(() => null)
    const loose = { type: 'object', properties: { title: { type: 'string' } } }
    await send(loose)
    await send({ ...loose, required: ['title'], additionalProperties: false })
    expect(bodies.map((b) => b.text?.format?.strict)).toEqual([false, true])
  })
})

describe('openai.embeddings (14.8)', () => {
  it('asks text-embedding-3-small for 512 numbers', async () => {
    const asked: { url: string; body: Record<string, unknown> }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        asked.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown> })
        return Response.json({ data: [{ embedding: [0.6, 0.8] }], usage: { prompt_tokens: 3 } })
      }),
    )
    const { embeddings } = openai
    const choice = await embedTexts(
      {
        choice: {
          ...embeddings!,
          model: embeddings!.model('sk-test'),
          ref: { providerId: 'openai', modelId: 'm' },
          local: false,
        },
        texts: ['hello'],
        purpose: 'query',
      },
      () => {},
    )
    vi.unstubAllGlobals()
    expect(asked[0]).toMatchObject({
      url: 'https://api.openai.com/v1/embeddings',
      body: { model: 'text-embedding-3-small', input: ['hello'], dimensions: 512 },
    })
    expect(choice[0]!.length).toBe(2)
  })
})
