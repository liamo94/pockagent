import { describe, expect, it } from 'vitest'
import { isBrowsing, stepHistory, takesArrow } from './message-history'

const at = (caret: number) => ({ start: caret, end: caret })

describe('takesArrow', () => {
  const browse = { entries: ['one line', 'first\nsecond'], index: 1 }

  it('starts with ↑ in an empty composer, never ↓', () => {
    expect(takesArrow('older', '', at(0), null)).toBe(true)
    expect(takesArrow('newer', '', at(0), null)).toBe(false)
  })

  it('leaves the arrows to a draft you typed', () => {
    expect(takesArrow('older', 'my draft', at(0), null)).toBe(false)
    expect(takesArrow('older', 'one line, edited', at(0), { ...browse, index: 0 })).toBe(false)
  })

  it('moves through a recalled message’s lines before leaving it', () => {
    expect(takesArrow('older', 'first\nsecond', at(3), browse)).toBe(true)
    expect(takesArrow('older', 'first\nsecond', at(8), browse)).toBe(false)
    expect(takesArrow('newer', 'first\nsecond', at(3), browse)).toBe(false)
    expect(takesArrow('newer', 'first\nsecond', at(8), browse)).toBe(true)
  })

  it('leaves the arrows alone while text is selected', () => {
    expect(takesArrow('older', 'one line', { start: 0, end: 3 }, { ...browse, index: 0 })).toBe(false)
  })
})

describe('stepHistory', () => {
  const browse = { entries: ['newest', 'middle', 'oldest'], index: 0 }

  it('goes older with ↑ and stops at the oldest', () => {
    const middle = stepHistory(browse, 'older')!
    expect(middle.index).toBe(1)
    expect(stepHistory({ ...browse, index: 2 }, 'older')!.index).toBe(2)
  })

  it('goes newer with ↓, and past the newest back to an empty composer', () => {
    expect(stepHistory({ ...browse, index: 2 }, 'newer')!.index).toBe(1)
    expect(stepHistory(browse, 'newer')).toBeNull()
  })

  it('knows when the composer still shows the entry', () => {
    expect(isBrowsing(browse, 'newest')).toBe(true)
    expect(isBrowsing(browse, 'newest!')).toBe(false)
    expect(isBrowsing(null, '')).toBe(false)
  })
})
