import { describe, expect, it } from 'vitest'
import { availableModel } from './model-ref'
import type { ProviderInfo } from './types'

const provider = (id: string, connected: boolean, modelIds: string[]): ProviderInfo =>
  ({ id, connected, models: modelIds.map((modelId) => ({ providerId: id, modelId, name: modelId })) }) as ProviderInfo

describe('availableModel', () => {
  const providers = [provider('anthropic', true, ['sonnet']), provider('openai', false, ['gpt-test'])]

  it('finds a model a connected provider offers', () => {
    expect(availableModel(providers, { providerId: 'anthropic', modelId: 'sonnet' })?.name).toBe('sonnet')
  })

  it('skips models that are gone or whose provider is disconnected', () => {
    expect(availableModel(providers, { providerId: 'anthropic', modelId: 'opus' })).toBeUndefined()
    expect(availableModel(providers, { providerId: 'openai', modelId: 'gpt-test' })).toBeUndefined()
    expect(availableModel(providers, null)).toBeUndefined()
  })
})
