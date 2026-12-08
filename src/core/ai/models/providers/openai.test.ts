import type { LanguageModelV4CallOptions } from '@ai-sdk/provider'
import { generateText, jsonSchema, Output } from 'ai'
import { describe, expect, it } from 'vitest'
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
