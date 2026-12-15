import { describe, expect, it } from 'vitest'
import { pickDefaultModel, pickModelForProvider } from '@shared/default-model'
import { chatModels, pickDescriber, pickSmallModel, prettyName } from './model-lists'
import { isOpenAIChatModel } from './providers/openai'

const isClaude = (id: string): boolean => id.startsWith('claude-')

describe('chatModels', () => {
  it('keeps only OpenAI chat models, newest first', () => {
    const models = chatModels(
      'openai',
      [
        { id: 'gpt-5.1', created: 3 },
        { id: 'gpt-5.1-mini', created: 4 },
        { id: 'gpt-5.1-2026-01-01', created: 5 },
        { id: 'gpt-4o-realtime-preview', created: 6 },
        { id: 'text-embedding-3-large', created: 7 },
        { id: 'dall-e-3', created: 8 },
        { id: 'o4', created: 2 },
      ],
      isOpenAIChatModel,
    )
    expect(models.map((m) => m.modelId)).toEqual(['gpt-5.1-mini', 'gpt-5.1', 'o4'])
  })

  it('uses the display name Anthropic sends', () => {
    const [model] = chatModels(
      'anthropic',
      [{ id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', created: 1 }],
      isClaude,
    )
    expect(model).toEqual({ providerId: 'anthropic', modelId: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' })
  })
})

describe('prettyName', () => {
  it('formats OpenAI ids', () => {
    expect(prettyName('gpt-5.1-mini')).toBe('GPT-5.1 Mini')
    expect(prettyName('o4-mini')).toBe('o4 Mini')
  })
})

const anthropic = chatModels(
  'anthropic',
  [
    { id: 'claude-opus-5-5', created: 3 },
    { id: 'claude-sonnet-5-5', created: 2 },
    { id: 'claude-haiku-5-5', created: 1 },
  ],
  isClaude,
)
const openai = chatModels(
  'openai',
  [
    { id: 'gpt-5.1-mini', created: 2 },
    { id: 'gpt-5.1', created: 1 },
  ],
  isOpenAIChatModel,
)

describe('pickDefaultModel', () => {
  it('prefers Sonnet, then a full-size GPT', () => {
    expect(pickDefaultModel([...openai, ...anthropic])?.modelId).toBe('claude-sonnet-5-5')
    expect(pickDefaultModel(openai)?.modelId).toBe('gpt-5.1')
    expect(pickDefaultModel([])).toBeNull()
  })

  it('never picks a Pro-tier model, even the newest', () => {
    const pro = { providerId: 'openai', modelId: 'gpt-5.5-pro', name: 'GPT-5.5 Pro' }
    const priced = { ...pro, modelId: 'gpt-5.5-max', price: { input: 15, output: 120 } }
    expect(pickDefaultModel([pro, priced, ...openai])?.modelId).toBe('gpt-5.1')
    expect(pickDefaultModel([pro])?.modelId).toBe('gpt-5.5-pro') // better than nothing
  })

  it('picks a model on this Mac only when nothing else is connected', () => {
    const local = { providerId: 'ollama', modelId: 'qwen3:8b', name: 'qwen3', billing: 'local' as const }
    expect(pickDefaultModel([local, ...openai])?.modelId).toBe('gpt-5.1')
    expect(pickDefaultModel([local])?.modelId).toBe('qwen3:8b')
  })

  it('picks Gemini’s newest Flash, then Claude Sonnet through OpenRouter, after Sonnet and GPT', () => {
    const gemini = ['gemini-3.1-pro', 'gemini-3-flash-preview', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'].map(
      (modelId) => ({ providerId: 'gemini', modelId, name: modelId }),
    )
    const router = ['openai/gpt-5.5', 'anthropic/claude-sonnet-5.5', 'anthropic/claude-haiku-5.5'].map((modelId) => ({
      providerId: 'openrouter',
      modelId,
      name: modelId,
    }))
    expect(pickDefaultModel(gemini)?.modelId).toBe('gemini-3-flash-preview')
    expect(pickDefaultModel(router)?.modelId).toBe('anthropic/claude-sonnet-5.5')
    expect(pickDefaultModel([...router, ...gemini, ...openai])?.modelId).toBe('gpt-5.1')
  })
})

describe('pickDescriber', () => {
  const ref = (providerId: string, modelId: string) => ({ providerId, modelId }) as const
  const models = [
    { ...ref('mock', 'mock'), name: 'Mock', capabilities: { vision: true } },
    { ...ref('mock', 'mock-mini'), name: 'Mock Mini', capabilities: { vision: false } },
    { ...ref('openai', 'gpt-5.5'), name: 'GPT-5.5', capabilities: { vision: true } },
    { ...ref('openai', 'gpt-5.5-mini'), name: 'GPT-5.5 Mini', capabilities: { vision: true } },
    { ...ref('ollama', 'llava'), name: 'LLaVA', billing: 'local' as const, capabilities: { vision: true } },
  ]
  it('takes the small model beside your new-chat model, or that model, when it sees', () => {
    expect(pickDescriber(models, [ref('openai', 'gpt-5.5'), null])).toEqual(ref('openai', 'gpt-5.5-mini'))
    // Mock's small model is Mock Mini, which can't see, so Mock itself.
    expect(pickDescriber(models, [ref('mock', 'mock')])).toEqual(ref('mock', 'mock'))
  })

  it('falls back to any small model that sees, never a local one, and none when nothing sees', () => {
    // Mock Mini is its own small model and can't see, so any small model that can.
    expect(pickDescriber(models, [null, ref('mock', 'mock-mini')])).toEqual(ref('openai', 'gpt-5.5-mini'))
    expect(pickDescriber([models[1]!, models[2]!], [ref('mock', 'mock-mini')])).toEqual(ref('openai', 'gpt-5.5'))
    expect(pickDescriber([models[1]!, models[4]!], [null])).toBeNull()
  })

  it('falls back to the cheapest that sees, not the first listed, nor a free one', () => {
    const priced = (modelId: string, input: number, output: number) => ({
      ...ref('openrouter', modelId),
      name: modelId,
      price: { input, output },
    })
    const big = [
      priced('openai/gpt-5.5-pro', 15, 120),
      { ...ref('openrouter', 'vendor/unpriced'), name: 'Unpriced' },
      priced('google/gemma:free', 0, 0),
      priced('anthropic/claude-sonnet-5-5', 3, 15),
      models[1]!,
    ]
    expect(pickDescriber(big, [ref('mock', 'mock-mini')])).toEqual(ref('openrouter', 'anthropic/claude-sonnet-5-5'))
  })
})

describe('pickSmallModel', () => {
  it('picks the small model from the same provider', () => {
    const all = [...anthropic, ...openai]
    expect(pickSmallModel(all, { providerId: 'anthropic', modelId: 'claude-opus-5-5' }).modelId).toBe(
      'claude-haiku-5-5',
    )
    expect(pickSmallModel(all, { providerId: 'openai', modelId: 'gpt-5.1' }).modelId).toBe('gpt-5.1-mini')
  })

  it('takes xAI’s fast model for side jobs (12.9)', () => {
    const grok = ['grok-4.7', 'grok-4-1-fast-non-reasoning'].map((modelId) => ({
      providerId: 'xai',
      modelId,
      name: modelId,
    }))
    expect(pickSmallModel(grok, { providerId: 'xai', modelId: 'grok-4.7' }).modelId).toBe('grok-4-1-fast-non-reasoning')
    // A key that lists no fast model, as Liam's did: the one that doesn't think.
    const slow = ['grok-4.7', 'grok-4.20-0309-non-reasoning'].map((modelId) => ({
      providerId: 'xai',
      modelId,
      name: modelId,
    }))
    expect(pickSmallModel(slow, { providerId: 'xai', modelId: 'grok-4.7' }).modelId).toBe(
      'grok-4.20-0309-non-reasoning',
    )
  })

  it('reads names as whole words: Gemini isn’t a mini, and neither is MiniMax', () => {
    const gemini = ['gemini-3.1-pro', 'gemini-3-flash', 'gemini-2.5-flash-lite'].map((modelId) => ({
      providerId: 'gemini',
      modelId,
      name: modelId,
    }))
    expect(pickSmallModel(gemini, { providerId: 'gemini', modelId: 'gemini-3.1-pro' }).modelId).toBe(
      'gemini-2.5-flash-lite',
    )
    const router = ['minimax/minimax-m2', 'openai/gpt-5-mini:free', 'openai/gpt-5-mini'].map((modelId) => ({
      providerId: 'openrouter',
      modelId,
      name: modelId,
    }))
    // A free variant's tight rate limits would get in the way of titles.
    expect(pickSmallModel(router, { providerId: 'openrouter', modelId: 'minimax/minimax-m2' }).modelId).toBe(
      'openai/gpt-5-mini',
    )
  })

  it('picks the cheapest small model with a price, not the first by name', () => {
    const gpt = (modelId: string, input?: number, output?: number) => ({
      providerId: 'openai',
      modelId,
      name: modelId,
      ...(input === undefined ? {} : { price: { input, output: output! } }),
    })
    // Newest first, as the list comes. A Mini sorts before a Nano by name, but costs fifteen times more.
    const listed = [
      gpt('gpt-5.5'),
      gpt('gpt-5.4-mini', 0.75, 4.5),
      gpt('gpt-5.4-nano', 0.2, 1.25),
      gpt('gpt-5-nano', 0.05, 0.4),
    ]
    const chat = { providerId: 'openai', modelId: 'gpt-5.5' } as const
    expect(pickSmallModel(listed, chat).modelId).toBe('gpt-5-nano')
    // A tie goes to the newer one, and a model with no price never counts as cheap.
    const tied = [gpt('gpt-6-mini'), gpt('gpt-5.6-nano', 0.05, 0.4), gpt('gpt-5-nano', 0.05, 0.4)]
    expect(pickSmallModel(tied, chat).modelId).toBe('gpt-5.6-nano')
    // With no prices at all, the best name first, as before.
    expect(pickSmallModel([gpt('gpt-5.4-nano'), gpt('gpt-5.4-mini')], chat).modelId).toBe('gpt-5.4-mini')
  })

  it('keeps a model on this Mac, rather than load a second one beside it', () => {
    const local = ['qwen3:8b', 'phi4-mini:latest'].map((modelId) => ({
      providerId: 'ollama',
      modelId,
      name: modelId,
      billing: 'local' as const,
    }))
    expect(pickSmallModel(local, { providerId: 'ollama', modelId: 'qwen3:8b' }).modelId).toBe('qwen3:8b')
  })

  it('falls back to the chat model', () => {
    const chat = { providerId: 'openai', modelId: 'gpt-5.1' } as const
    expect(pickSmallModel([], chat)).toEqual(chat)
  })
})

describe('pickModelForProvider', () => {
  const gpt = (modelId: string, output: number) => ({
    providerId: 'openai' as const,
    modelId,
    name: modelId,
    price: { input: 1, output },
  })
  const models = [gpt('gpt-6.1-terra', 5), gpt('gpt-5.5-pro', 180), gpt('gpt-6-luna', 0.5)]
  const ref = (modelId: string) => ({ providerId: 'openai' as const, modelId })

  it('returns the model you used last with that provider', () => {
    expect(
      pickModelForProvider(models, [{ providerId: 'claude-code', modelId: 'sonnet' }, ref('gpt-6-luna')], null),
    ).toEqual(ref('gpt-6-luna'))
  })

  it('skips a Pro-tier model you used before', () => {
    expect(pickModelForProvider(models, [ref('gpt-5.5-pro'), ref('gpt-6-luna')], null)).toEqual(ref('gpt-6-luna'))
    expect(pickModelForProvider(models, [ref('gpt-5.5-pro')], null)).toEqual(ref('gpt-6.1-terra'))
  })

  it('falls back to your default, then the best model', () => {
    expect(pickModelForProvider(models, [], ref('gpt-6-luna'))).toEqual(ref('gpt-6-luna'))
    expect(pickModelForProvider(models, [], null)).toEqual(ref('gpt-6.1-terra'))
  })
})
