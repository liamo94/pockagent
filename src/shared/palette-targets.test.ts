import { describe, expect, it } from 'vitest'
import { modelValue, targetOf } from './palette-targets'

describe('targetOf', () => {
  it('reads the chat, model or saved prompt a ⌘K row is for', () => {
    expect(targetOf('chat:c1')).toEqual({ kind: 'chat', id: 'c1' })
    expect(targetOf('prompt:p1')).toEqual({ kind: 'prompt', id: 'p1' })
    const routed = { providerId: 'openrouter', modelId: 'anthropic/claude-haiku-5.5:free' }
    expect(targetOf(modelValue(routed))).toEqual({ kind: 'model', model: routed })
  })

  it('has nothing for rows without actions', () => {
    expect(targetOf('command:new-chat')).toBeNull()
    expect(targetOf('chat:more')).toBeNull()
    expect(targetOf('model:no-provider')).toBeNull()
    expect(targetOf(null)).toBeNull()
  })
})
