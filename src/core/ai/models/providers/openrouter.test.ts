import type { LanguageModelV4CallOptions } from '@ai-sdk/provider'
import { generateText, jsonSchema, Output } from 'ai'
import { describe, expect, it } from 'vitest'
import { openrouter, routerModels, routerShortList, schemaRequired, strictWhenItCan, withReasoning } from './openrouter'

const text = { input_modalities: ['text'], output_modalities: ['text'] }

describe('routerModels', () => {
  it('keeps text models, newest first, with OpenRouter’s own price, limits and capabilities', () => {
    const models = routerModels([
      {
        id: 'anthropic/claude-sonnet-5.5',
        name: 'Anthropic: Claude Sonnet 5.5',
        created: 2,
        description: 'Balanced.\nMore detail.',
        context_length: 1_000_000,
        architecture: { input_modalities: ['text', 'image', 'file'], output_modalities: ['text'] },
        pricing: { prompt: '0.000003', completion: '0.000015', input_cache_read: '0.0000003' },
        top_provider: { max_completion_tokens: 64_000 },
        supported_parameters: ['reasoning', 'tools', 'structured_outputs'],
      },
      { id: 'meta-llama/llama-5:free', created: 3, architecture: text, pricing: { prompt: '0', completion: '0' } },
      {
        id: 'openai/gpt-image-2',
        created: 4,
        architecture: { input_modalities: ['text'], output_modalities: ['image'] },
      },
    ])
    expect(models.map((m) => m.modelId)).toEqual(['meta-llama/llama-5:free', 'anthropic/claude-sonnet-5.5'])
    expect(models[0]).toMatchObject({ name: 'meta-llama/llama-5:free', price: { input: 0, output: 0 } })
    expect(models[1]).toEqual({
      providerId: 'openrouter',
      modelId: 'anthropic/claude-sonnet-5.5',
      name: 'Anthropic: Claude Sonnet 5.5',
      price: { input: 3, output: 15, cacheRead: 0.3 },
      about: 'Balanced.',
      limits: { context: 1_000_000, output: 64_000 },
      capabilities: {
        vision: true,
        pdf: true,
        reasoning: true,
        reasoningLevels: ['none', 'low', 'medium', 'high', 'xhigh'],
        tools: true,
        structuredOutput: true,
      },
    })
    expect(models[0]!.capabilities?.structuredOutput).toBe(false)
  })
})

describe('routerModels’ thinking levels (7.8)', () => {
  const thinker = (reasoning: object) =>
    routerModels([{ id: 'meta/muse', architecture: text, supported_parameters: ['reasoning'], reasoning }])[0]!
      .capabilities?.reasoningLevels

  it('takes the efforts the list gives, so a model that has to think offers no Off', () => {
    expect(thinker({ mandatory: true, supported_efforts: ['max', 'high', 'low', 'minimal'] })).toEqual([
      'max',
      'high',
      'low',
      'minimal',
    ])
    expect(thinker({ mandatory: true })).toEqual(['low', 'medium', 'high', 'xhigh'])
    expect(thinker({})).toEqual(['none', 'low', 'medium', 'high', 'xhigh'])
  })
})

describe('routerShortList', () => {
  it('picks each maker’s newest model of each kind, leaving out variants', () => {
    const ids = [
      'anthropic/claude-sonnet-5.5',
      'anthropic/claude-sonnet-5',
      'anthropic/claude-haiku-5.5',
      'openai/gpt-6-pro',
      'openai/gpt-6',
      'openai/gpt-6-mini',
      'google/gemini-4-flash-lite',
      'google/gemini-4-flash',
      'deepseek/deepseek-v5:free',
      'deepseek/deepseek-v5',
      'qwen/qwen4-vl',
      'qwen/qwen4',
      'minimax/minimax-m3',
    ]
    const models = ids.map((modelId) => ({ providerId: 'openrouter', modelId, name: modelId }))
    expect(routerShortList(models)).toEqual([
      'anthropic/claude-sonnet-5.5',
      'anthropic/claude-haiku-5.5',
      'openai/gpt-6',
      'openai/gpt-6-mini',
      'google/gemini-4-flash',
      'deepseek/deepseek-v5',
      'qwen/qwen4',
    ])
  })
})

describe('routerShortList on OpenRouter’s real list (7.8)', () => {
  it('finds GPT-6’s and Gemini 4’s flagship and cheap models by their names', () => {
    const ids = [
      'openai/gpt-6.2-astra-pro',
      'openai/gpt-6.2-astra',
      'openai/gpt-6.2-sol',
      'openai/gpt-6-luna-pro',
      'openai/gpt-6-luna',
      'openai/gpt-5.6-cyber',
      'openai/gpt-5.4-mini',
      'google/gemini-4-argon',
      'google/gemini-3.8-flash',
      'google/gemini-3.1-pro-preview-customtools',
      'google/gemini-3.1-pro-preview',
    ]
    const models = ids.map((modelId) => ({ providerId: 'openrouter', modelId, name: modelId }))
    expect(routerShortList(models)).toEqual([
      'openai/gpt-6.2-astra',
      'openai/gpt-6-luna',
      'google/gemini-4-argon',
      'google/gemini-3.8-flash',
    ])
  })
})

describe('schemaRequired', () => {
  it('sends a reply shape only to hosts that take a schema, and leaves other requests alone', () => {
    const plain = { prompt: [], providerOptions: { openrouter: { user: 'x' } } } as LanguageModelV4CallOptions
    expect(schemaRequired(plain)).toEqual(plain)
    const shaped = {
      ...plain,
      responseFormat: { type: 'json', schema: { type: 'object' } },
    } as LanguageModelV4CallOptions
    expect(schemaRequired(shaped).providerOptions?.openrouter).toEqual({
      user: 'x',
      provider: { require_parameters: true },
    })
  })
})

describe('withReasoning', () => {
  const params = (reasoning?: LanguageModelV4CallOptions['reasoning']) =>
    ({
      prompt: [],
      ...(reasoning ? { reasoning } : {}),
      providerOptions: { openrouter: { user: 'x' } },
    }) as LanguageModelV4CallOptions

  it('passes the thinking level as OpenRouter’s own setting', () => {
    expect(withReasoning(params('low')).providerOptions).toEqual({
      openrouter: { user: 'x', reasoning: { effort: 'low' } },
    })
    expect(withReasoning(params('none')).providerOptions?.openrouter).toMatchObject({ reasoning: { effort: 'none' } })
    expect(withReasoning(params('max')).providerOptions?.openrouter).toMatchObject({ reasoning: { effort: 'max' } })
  })

  it('leaves the model’s default alone', () => {
    expect(withReasoning(params())).toEqual(params())
    expect(withReasoning(params('provider-default')).providerOptions).toEqual({ openrouter: { user: 'x' } })
  })
})

describe('strictWhenItCan', () => {
  const asking = (schema: Record<string, unknown>) =>
    ({ prompt: [], responseFormat: { type: 'json', schema, name: 'Event' } }) as LanguageModelV4CallOptions

  it('sends a schema of your own that isn’t strict as non-strict, and leaves a strict one to the provider', () => {
    const loose = { type: 'object', properties: { title: { type: 'string' } } }
    expect(strictWhenItCan(asking(loose)).providerOptions?.openrouter).toEqual({
      response_format: { type: 'json_schema', json_schema: { name: 'Event', schema: loose, strict: false } },
    })
    const strict = { ...loose, required: ['title'], additionalProperties: false }
    expect(strictWhenItCan(asking(strict))).toEqual(asking(strict))
  })

  it('replaces the response format in the body the provider sends', async () => {
    const bodies: Record<string, unknown>[] = []
    const fetch: typeof globalThis.fetch = async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)))
      return Response.json({
        id: 'x',
        model: 'openai/gpt-x',
        choices: [{ index: 0, message: { role: 'assistant', content: '{"title":"Lunch"}' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
      })
    }
    const loose = { type: 'object' as const, properties: { title: { type: 'string' as const } } }
    await generateText({
      model: openrouter.languageModel('sk-or-test', 'openai/gpt-x', fetch),
      prompt: 'Lunch',
      output: Output.object({ schema: jsonSchema(loose), name: 'Event' }),
    })
    expect(bodies[0]!.response_format).toEqual({
      type: 'json_schema',
      json_schema: { name: 'Event', schema: loose, strict: false },
    })
    expect(bodies[0]!.provider).toEqual({ require_parameters: true })
  })
})
