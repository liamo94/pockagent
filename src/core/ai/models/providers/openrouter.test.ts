import type { LanguageModelV4CallOptions } from '@ai-sdk/provider'
import { generateText, jsonSchema, Output } from 'ai'
import { describe, expect, it } from 'vitest'
import { withCacheBreakpoints, withSession } from '../../prompt-caching'
import { fromSdkUsage } from '../../usage'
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

describe('prompt caching for Claude (7.9)', () => {
  it('marks breakpoints only for Claude, whose cache needs them', () => {
    const marks = openrouter.cacheBreakpoints as (modelId: string) => boolean
    expect(marks('anthropic/claude-haiku-5.5')).toBe(true)
    expect(marks('openai/gpt-6-luna')).toBe(false)
    expect(marks('google/gemini-4-argon')).toBe(false)
  })

  it('prices the 1-hour cache from the list', () => {
    const [haiku] = routerModels([
      {
        id: 'anthropic/claude-haiku-5.5',
        architecture: text,
        pricing: {
          prompt: '0.0000001',
          completion: '0.0000005',
          input_cache_read: '0.00000001',
          input_cache_write: '0.000000125',
          input_cache_write_1h: '0.0000002',
        },
      },
    ])
    expect(haiku!.price).toEqual({ input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125, cacheWriteHour: 0.2 })
  })

  it('reads a long prompt’s prices from the overrides (7.23)', () => {
    const [haiku] = routerModels([
      {
        id: 'anthropic/claude-haiku-5.5',
        architecture: text,
        pricing: {
          prompt: '0.0000001',
          completion: '0.0000005',
          input_cache_read: '0.00000001',
          overrides: [
            {
              min_prompt_tokens: 100000,
              prompt: '0.0000005',
              completion: '0.0000025',
              input_cache_read: '0.00000005',
              input_cache_write_1h: '0.000001',
            },
          ],
        },
      },
    ])
    expect(haiku!.price).toEqual({
      input: 0.1,
      output: 0.5,
      cacheRead: 0.01,
      tiers: [{ above: 99999, input: 0.5, output: 2.5, cacheRead: 0.05, cacheWriteHour: 1 }],
    })
  })

  it('sends cache_control and the chat’s session, and reads what the cache did from the usage', async () => {
    const bodies: Record<string, unknown>[] = []
    const fetch: typeof globalThis.fetch = async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)))
      return Response.json({
        id: 'x',
        model: 'anthropic/claude-haiku-5.5',
        choices: [{ index: 0, message: { role: 'assistant', content: 'Hi' }, finish_reason: 'stop' }],
        usage: {
          prompt_tokens: 1_200,
          completion_tokens: 2,
          total_tokens: 1_202,
          prompt_tokens_details: { cached_tokens: 1_000, cache_write_tokens: 150 },
        },
      })
    }
    const label = { kind: 'reply', chatId: 'chat-1' } as const
    const plain = openrouter.languageModel('sk-or-test', 'anthropic/claude-haiku-5.5', fetch)
    const model = withCacheBreakpoints(withSession(plain, label, openrouter.sameHost!('chat-1')), label, '1h')
    const result = await generateText({
      model,
      instructions: 'Be brief.',
      messages: [
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi' },
        { role: 'user', content: 'Again' },
      ],
    })
    const cacheControl = { type: 'ephemeral', ttl: '1h' }
    expect(bodies[0]!.session_id).toBe('chat-1')
    expect(bodies[0]!.messages).toEqual([
      { role: 'system', content: [{ type: 'text', text: 'Be brief.', cache_control: cacheControl }] },
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'Hi' },
      { role: 'user', content: [{ type: 'text', text: 'Again', cache_control: cacheControl }] },
    ])
    expect(fromSdkUsage(result.usage)).toMatchObject({
      inputTokens: 1_200,
      cachedInputTokens: 1_000,
      cacheWriteTokens: 150,
    })
  })

  it('sends Anthropic at most four breakpoints after a step with four tool calls', async () => {
    let body: { messages: { role: string; content?: unknown; cache_control?: unknown }[] } | undefined
    const fetch: typeof globalThis.fetch = async (_url, init) => {
      body = JSON.parse(String(init?.body))
      throw new Error('No network in tests.')
    }
    const label = { kind: 'reply', chatId: 'chat-1' } as const
    const ids = ['a', 'b', 'c', 'd']
    const model = withCacheBreakpoints(
      openrouter.languageModel('sk-or-test', 'anthropic/claude-haiku-5.5', fetch),
      label,
    )
    await generateText({
      model,
      instructions: 'Be brief.',
      messages: [
        { role: 'user', content: 'Look up four things' },
        {
          role: 'assistant',
          content: ids.map((id) => ({ type: 'tool-call' as const, toolCallId: id, toolName: 'look', input: {} })),
        },
        {
          role: 'tool',
          content: ids.map((id) => ({
            type: 'tool-result' as const,
            toolCallId: id,
            toolName: 'look',
            output: { type: 'text' as const, value: id },
          })),
        },
      ],
      maxRetries: 0,
    }).catch(() => {})
    // The system prompt's, and the last tool result's: not one on each result.
    const marked = body!.messages.filter((m) => m.cache_control || JSON.stringify(m.content).includes('cache_control'))
    expect(marked.map((m) => m.role)).toEqual(['system', 'tool'])
    expect(body!.messages.at(-1)!.cache_control).toEqual({ type: 'ephemeral', ttl: '5m' })
  })

  it('sends no session with a title, which nothing sends again', async () => {
    const bodies: Record<string, unknown>[] = []
    const fetch: typeof globalThis.fetch = async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)))
      return Response.json({
        id: 'x',
        model: 'anthropic/claude-haiku-5.5',
        choices: [{ index: 0, message: { role: 'assistant', content: 'A title' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
      })
    }
    const label = { kind: 'title', chatId: 'chat-1' } as const
    const plain = openrouter.languageModel('sk-or-test', 'anthropic/claude-haiku-5.5', fetch)
    await generateText({ model: withSession(plain, label, openrouter.sameHost!('chat-1')), prompt: 'Name it' })
    expect(bodies[0]!.session_id).toBeUndefined()
  })
})
