import { describe, expect, it } from 'vitest'
import { availableModel } from './model-ref'
import type { ModelInfo } from './types'

const model = (providerId: string, modelId: string): ModelInfo => ({ providerId, modelId, name: modelId }) as ModelInfo

describe('availableModel', () => {
  // Every model the connected providers have: a disconnected one's aren't there.
  const models = [model('anthropic', 'sonnet'), model('openrouter', 'unticked/model')]

  it('finds a model a connected provider offers, one the pickers leave out too (7.24)', () => {
    expect(availableModel(models, { providerId: 'anthropic', modelId: 'sonnet' })?.name).toBe('sonnet')
    expect(availableModel(models, { providerId: 'openrouter', modelId: 'unticked/model' })).toBe(models[1])
  })

  it('skips models that are gone or whose provider is disconnected', () => {
    expect(availableModel(models, { providerId: 'anthropic', modelId: 'opus' })).toBeUndefined()
    expect(availableModel(models, { providerId: 'openai', modelId: 'gpt-test' })).toBeUndefined()
    expect(availableModel(models, null)).toBeUndefined()
  })
})
