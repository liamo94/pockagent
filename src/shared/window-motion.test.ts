import { describe, expect, it } from 'vitest'
import { fadeOpacity, growOrigin } from './window-motion'

describe('fadeOpacity', () => {
  it('starts and ends where it says', () => {
    expect(fadeOpacity(0, 1, 0)).toBe(0)
    expect(fadeOpacity(0, 1, 1)).toBe(1)
    expect(fadeOpacity(1, 0, 1)).toBe(0)
    expect(fadeOpacity(0, 1, 2)).toBe(1)
  })

  it('eases out as it opens and in as it hides', () => {
    expect(fadeOpacity(0, 1, 0.5)).toBeGreaterThan(0.8)
    expect(fadeOpacity(1, 0, 0.5)).toBe(0.75)
  })

  it('carries on from part way, as when it opens again while hiding', () => {
    expect(fadeOpacity(0.4, 1, 0)).toBe(0.4)
    expect(fadeOpacity(0.4, 1, 1)).toBe(1)
  })
})

describe('growOrigin', () => {
  const window = { x: 100, y: 200, width: 440, height: 600 }

  it('is the centre when it came from nowhere in particular', () => {
    expect(growOrigin(window, null)).toEqual({ x: 220, y: 300 })
  })

  it('is the point it came from, in the window', () => {
    expect(growOrigin(window, { x: 320, y: 500 })).toEqual({ x: 220, y: 300 })
    // The menu bar icon, above the window: its top edge, under the icon.
    expect(growOrigin(window, { x: 150, y: 25 })).toEqual({ x: 50, y: 0 })
  })

  it('stays inside the window when it was kept clear of a screen edge', () => {
    expect(growOrigin(window, { x: 5, y: 900 })).toEqual({ x: 0, y: 600 })
  })
})
