import { describe, expect, it } from 'vitest'
import { keepUnchanged, sameValue } from './keep-unchanged'

const chat = (id: string, title = id, tags: string[] = []) => ({
  id,
  title,
  tags,
  model: { providerId: 'mock', modelId: 'm' },
})

describe('sameValue', () => {
  it('compares values all the way down', () => {
    expect(sameValue(chat('a'), chat('a'))).toBe(true)
    expect(sameValue(chat('a', 'A', ['x']), chat('a', 'A', ['x']))).toBe(true)
    expect(sameValue(chat('a', 'A', ['x']), chat('a', 'A', ['y']))).toBe(false)
    expect(sameValue({ a: 1 }, { a: 1, b: undefined })).toBe(false)
    expect(sameValue({ a: null }, { a: undefined })).toBe(false)
    expect(sameValue([1, 2], [1, 2])).toBe(true)
    expect(sameValue([1, 2], { 0: 1, 1: 2 })).toBe(false)
    expect(sameValue(Number.NaN, Number.NaN)).toBe(true)
  })
})

describe('keepUnchanged', () => {
  it('keeps the old object for each chat that didn’t change', () => {
    const prev = [chat('a'), chat('b'), chat('c')]
    const next = [chat('a'), chat('b', 'B renamed'), chat('c')]
    const kept = keepUnchanged(prev, next)
    expect(kept).not.toBe(prev)
    expect(kept[0]).toBe(prev[0])
    expect(kept[1]).toBe(next[1])
    expect(kept[2]).toBe(prev[2])
  })

  it('keeps the old list when nothing changed', () => {
    const prev = [chat('a'), chat('b')]
    expect(keepUnchanged(prev, [chat('a'), chat('b')])).toBe(prev)
  })

  it('gives a new list when the order, or what’s in it, changed', () => {
    const prev = [chat('a'), chat('b')]
    const moved = keepUnchanged(prev, [chat('b'), chat('a')])
    expect(moved).not.toBe(prev)
    expect(moved[0]).toBe(prev[1])
    expect(moved[1]).toBe(prev[0])
    const added = keepUnchanged(prev, [chat('c'), chat('a'), chat('b')])
    expect(added.map((c) => c.id)).toEqual(['c', 'a', 'b'])
    expect(added[1]).toBe(prev[0])
    expect(keepUnchanged(prev, [chat('a')])).toEqual([prev[0]])
  })
})
