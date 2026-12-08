import { describe, expect, it } from 'vitest'
import { pickDefaultModel, pickModelForProvider } from '@shared/default-model'
import { chatModels, pickSmallModel, prettyName } from './model-lists'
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

describe('pickSmallModel', () => {
  it('picks the small model from the same provider', () => {
    const all = [...anthropic, ...openai]
    expect(pickSmallModel(all, { providerId: 'anthropic', modelId: 'claude-opus-5-5' }).modelId).toBe(
      'claude-haiku-5-5',
    )
    expect(pickSmallModel(all, { providerId: 'openai', modelId: 'gpt-5.1' }).modelId).toBe('gpt-5.1-mini')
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
