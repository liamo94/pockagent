import { describe, expect, it } from 'vitest'
import { foldKey, setFold } from './open-folds'

describe('foldKey', () => {
  it('names a message, or one of its parts', () => {
    expect(foldKey('m1')).toBe('m1')
    expect(foldKey('m1', 0)).toBe('m1#0')
    expect(foldKey('m1', 2)).not.toBe(foldKey('m2', 2))
  })
})

describe('setFold', () => {
  it('opens and closes a fold', () => {
    const open = setFold({}, 'm1#0', true)
    expect(open).toEqual({ 'm1#0': true })
    expect(setFold(open, 'm1#0', false)).toEqual({})
  })

  it('returns the same record when nothing changes, so the store skips a render', () => {
    const folds = { 'm1#0': true as const }
    expect(setFold(folds, 'm1#0', true)).toBe(folds)
    expect(setFold(folds, 'm2', false)).toBe(folds)
  })

  it('leaves other folds alone', () => {
    const folds = setFold(setFold({}, 'm1#0', true), 'm2', true)
    expect(setFold(folds, 'm1#0', false)).toEqual({ m2: true })
  })
})
