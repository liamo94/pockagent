import { describe, expect, it } from 'vitest'
import { typedWindowSize, windowSizeName } from './window-size'

describe('typedWindowSize (12.17)', () => {
  it('reads a share or a preset typed into ⌘K', () => {
    expect(typedWindowSize('size 60%')).toEqual({ share: 60 })
    expect(typedWindowSize('size 75')).toEqual({ share: 75 })
    expect(typedWindowSize('Window size Large')).toEqual({ preset: 'large' })
  })

  it('ignores anything else', () => {
    expect(typedWindowSize('size')).toBeNull()
    expect(typedWindowSize('size 10%')).toBeNull()
    expect(typedWindowSize('size huge')).toBeNull()
    expect(typedWindowSize('resize 60')).toBeNull()
  })

  it('names a size', () => {
    expect(windowSizeName({ share: 60 })).toBe('60% of the screen')
    expect(windowSizeName({ preset: 'small' })).toBe('Small')
  })
})
