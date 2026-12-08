import type { LanguageModelV4CallOptions } from '@ai-sdk/provider'
import { describe, expect, it } from 'vitest'
import { routerModels, routerShortList, withReasoning } from './openrouter'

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
        supported_parameters: ['reasoning', 'tools'],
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
      capabilities: { vision: true, pdf: true, reasoning: true, tools: true },
    })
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

describe('withReasoning', () => {
  const params = (reasoning?: LanguageModelV4CallOptions['reasoning']) =>
    ({
      prompt: [],
      ...(reasoning ? { reasoning } : {}),
      providerOptions: { openrouter: { user: 'x' } },
    }) as LanguageModelV4CallOptions

  it('passes the thinking level as OpenRouter’s own setting, Max as its top', () => {
    expect(withReasoning(params('low')).providerOptions).toEqual({
      openrouter: { user: 'x', reasoning: { effort: 'low' } },
    })
    expect(withReasoning(params('none')).providerOptions?.openrouter).toMatchObject({ reasoning: { effort: 'none' } })
    expect(withReasoning(params('max')).providerOptions?.openrouter).toMatchObject({ reasoning: { effort: 'xhigh' } })
  })

  it('leaves the model’s default alone', () => {
    expect(withReasoning(params())).toEqual(params())
    expect(withReasoning(params('provider-default')).providerOptions).toEqual({ openrouter: { user: 'x' } })
  })
})
