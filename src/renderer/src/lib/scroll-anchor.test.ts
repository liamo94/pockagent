import { describe, expect, it } from 'vitest'
import { keptScrollTop } from './scroll-anchor'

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
