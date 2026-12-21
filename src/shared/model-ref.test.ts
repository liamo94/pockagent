import { describe, expect, it } from 'vitest'
import { availableModel, MAX_STARRED, starNumber, toggleStarred } from './model-ref'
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

describe('starred models', () => {
  const ref = (modelId: string) => ({ providerId: 'anthropic' as const, modelId })
  it('stars at the end and unstars in place, the rest moving up', () => {
    const one = toggleStarred([], { ...ref('a'), name: 'A' } as never)!
    expect(one).toEqual([ref('a')])
    const three = toggleStarred(toggleStarred(one, ref('b'))!, ref('c'))!
    expect(starNumber(three, ref('c'))).toBe(3)
    const two = toggleStarred(three, ref('a'))!
    expect(two).toEqual([ref('b'), ref('c')])
    expect(starNumber(two, ref('c'))).toBe(2)
    expect(starNumber(two, ref('a'))).toBeNull()
  })
  it('stars nine at most, but still unstars when full', () => {
    const full = Array.from({ length: MAX_STARRED }, (_, i) => ref(`m${i}`))
    expect(toggleStarred(full, ref('x'))).toBeNull()
    expect(toggleStarred(full, ref('m0'))).toHaveLength(8)
  })
})
