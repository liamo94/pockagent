import { describe, expect, it } from 'vitest'
import { nextTextSize } from './appearance'

describe('nextTextSize (12.18)', () => {
  it('steps up and down through the sizes', () => {
    expect(nextTextSize(100, 1)).toBe(110)
    expect(nextTextSize(100, -1)).toBe(90)
    expect(nextTextSize(115, 1)).toBe(120)
  })

  it('stops at the ends', () => {
    expect(nextTextSize(140, 1)).toBeNull()
    expect(nextTextSize(90, -1)).toBeNull()
  })
})
