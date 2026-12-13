import { describe, expect, it } from 'vitest'
import { harnessModel, NEEDS_HARNESS_MARKER, takeMarker, withoutMarker } from './needs-harness'

describe('noticing a chat needs a harness (9.17)', () => {
  it('takes the model’s marker out of its reply, and says it was there', () => {
    const { parts, found } = takeMarker([
      { type: 'reasoning', text: 'Hm.' },
      { type: 'text', text: `Change line 3 to return early.\n\n${NEEDS_HARNESS_MARKER}` },
    ])
    expect(found).toBe(true)
    expect(parts[1]).toEqual({ type: 'text', text: 'Change line 3 to return early.' })
    expect(takeMarker([{ type: 'text', text: 'Hello.' }]).found).toBe(false)
    expect(withoutMarker(`Half [[needs-harness]]`)).toBe('Half')
  })

  it('continues in the Claude Code model you used last, else Sonnet, else none', () => {
    const models = [
      { providerId: 'anthropic', modelId: 'claude-sonnet-5', name: 'Sonnet (key)' },
      { providerId: 'claude-code', modelId: 'opus', name: 'Opus' },
      { providerId: 'claude-code', modelId: 'sonnet', name: 'Sonnet' },
    ]
    const chat = (providerId: string, modelId: string, lastActiveAt: number) => ({
      model: { providerId, modelId },
      lastActiveAt,
    })
    expect(harnessModel([chat('claude-code', 'opus', 2), chat('anthropic', 'claude-sonnet-5', 3)], models)?.name).toBe(
      'Opus',
    )
    // One you used that's gone since doesn't count.
    expect(harnessModel([chat('claude-code', 'haiku', 5)], models)?.name).toBe('Sonnet')
    expect(harnessModel([], models.slice(0, 1))).toBeNull()
  })
})
