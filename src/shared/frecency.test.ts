import { describe, expect, it } from 'vitest'
import { addPick, frecency, HALF_LIFE_MS, pickKey, readPicks } from './frecency'

describe('frecency', () => {
  it('adds up picks, and halves every half-life', () => {
    let picks = addPick({}, 'command:a', 0)
    picks = addPick(picks, 'command:a', 0)
    expect(frecency(picks, 'command:a', 0)).toBeCloseTo(2)
    expect(frecency(picks, 'command:a', HALF_LIFE_MS)).toBeCloseTo(1)
    expect(frecency(picks, 'command:b', 0)).toBe(0)
  })

  it('ranks something picked often a while ago against something picked once just now', () => {
    let picks = {}
    for (let i = 0; i < 5; i++) picks = addPick(picks, 'command:often', 0)
    picks = addPick(picks, 'command:once', 2 * HALF_LIFE_MS)
    const now = 2 * HALF_LIFE_MS
    // 5 picks two half-lives ago are worth 1.25: more than one pick now.
    expect(frecency(picks, 'command:often', now)).toBeGreaterThan(frecency(picks, 'command:once', now))
  })

  it('forgets picks that have faded away', () => {
    const picks = addPick(addPick({}, 'command:old', 0), 'command:new', 6 * HALF_LIFE_MS)
    expect(Object.keys(picks)).toEqual(['command:new'])
  })

  it('names what was picked', () => {
    expect(pickKey.model({ providerId: 'anthropic', modelId: 'opus' })).toBe('model:anthropic/opus')
  })

  it('reads only well-formed picks, else starts from the old recent commands', () => {
    expect(readPicks({ a: { score: 1, at: 2 }, b: { score: 'x' }, c: null }, undefined, 0)).toEqual({
      a: { score: 1, at: 2 },
    })
    expect(Object.keys(readPicks(undefined, ['new-chat', 3], 0))).toEqual(['command:new-chat'])
    expect(readPicks(undefined, 'new-chat', 0)).toEqual({})
  })
})
