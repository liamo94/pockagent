import { describe, expect, it } from 'vitest'
import { keptScrollTop, stillHeld, type PlaceHold } from './scroll-anchor'

describe('keptScrollTop', () => {
  it('scrolls down by as much as the text moved down', () => {
    // Narrower: the replies above wrap onto more lines, so the text you were reading is lower.
    expect(keptScrollTop(1000, 8, 76, 5000)).toBe(1068)
  })

  it('scrolls up by as much as the text moved up', () => {
    expect(keptScrollTop(1000, 8, -60, 5000)).toBe(932)
  })

  it('leaves the list alone when the text is where it was', () => {
    expect(keptScrollTop(1000, 8, 8, 5000)).toBeNull()
    expect(keptScrollTop(1000, 8, 8.3, 5000)).toBeNull()
  })

  it('stays within what the list can scroll to', () => {
    expect(keptScrollTop(4990, 8, 100, 5000)).toBe(5000)
    expect(keptScrollTop(20, 8, -100, 5000)).toBe(0)
    expect(keptScrollTop(5000, 8, 100, 5000)).toBeNull()
  })
})

describe('stillHeld', () => {
  const hold: PlaceHold = { anchor: { node: {} as Node, offset: 3, top: 8 }, until: 1300, scrollTop: 2811.5 }

  it('keeps holding while the list is where the hold left it', () => {
    expect(stillHeld(hold, 2811.5, 1100)).toBe(hold)
    // Rounded to the screen's pixels.
    expect(stillHeld(hold, 2811.25, 1100)).toBe(hold)
  })

  it('lets go when a key scrolls the list (Page Down, Space, the arrows)', () => {
    expect(stillHeld(hold, 2811.5 + 520, 1100)).toBeNull()
    expect(stillHeld(hold, 2811.5 - 40, 1100)).toBeNull()
  })

  it('lets go when find jumps to a match, or ⌥↓ to a message', () => {
    expect(stillHeld(hold, 6200, 1100)).toBeNull()
    expect(stillHeld(hold, 900, 1100)).toBeNull()
  })

  it('lets go once its time is up', () => {
    expect(stillHeld(hold, 2811.5, 1301)).toBeNull()
  })

  it('has nothing to hold without a hold', () => {
    expect(stillHeld(null, 2811.5, 1100)).toBeNull()
  })
})
