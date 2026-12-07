import { describe, expect, it } from 'vitest'
import { clamp, EDGE_MARGIN } from './placement'

const screen = { x: 0, y: 25, width: 1000, height: 700 }

describe('clamp', () => {
  it('keeps the window clear of the edges', () => {
    expect(clamp({ x: -50, y: 0, width: 400, height: 300 }, screen)).toEqual({
      x: EDGE_MARGIN,
      y: 25 + EDGE_MARGIN,
      width: 400,
      height: 300,
    })
    expect(clamp({ x: 900, y: 600, width: 400, height: 300 }, screen)).toEqual({
      x: 1000 - EDGE_MARGIN - 400,
      y: 725 - EDGE_MARGIN - 300,
      width: 400,
      height: 300,
    })
  })

  it('leaves a window that already fits alone', () => {
    const rect = { x: 300, y: 200, width: 400, height: 300 }
    expect(clamp(rect, screen)).toEqual(rect)
  })

  it('shrinks one too big for the screen', () => {
    expect(clamp({ x: 0, y: 0, width: 2000, height: 2000 }, screen)).toEqual({
      x: EDGE_MARGIN,
      y: 25 + EDGE_MARGIN,
      width: 1000 - 2 * EDGE_MARGIN,
      height: 700 - 2 * EDGE_MARGIN,
    })
  })

  it('can go right up to the edge, for where you left it', () => {
    expect(clamp({ x: -10, y: 25, width: 400, height: 300 }, screen, 0)).toMatchObject({ x: 0, y: 25 })
  })
})
