import { describe, expect, it } from 'vitest'
import {
  clamp,
  EDGE_MARGIN,
  glidedTo,
  morphFrame,
  nudged,
  placedAt,
  resized,
  screensKey,
  snapped,
  stepped,
} from './placement'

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

describe('resized and stepped (12.17)', () => {
  const area = { x: 0, y: 25, width: 1440, height: 875 }
  const window = { x: 500, y: 200, width: 440, height: 580 }
  const min: [number, number] = [360, 320]

  it('takes a preset about its centre', () => {
    expect(resized(window, { width: 520, height: 760 }, area, min)).toEqual({ x: 460, y: 110, width: 520, height: 760 })
  })

  it('takes a share of the screen: the small window only in height', () => {
    expect(resized(window, { share: 60, heightOnly: true }, area, min)).toMatchObject({ width: 440, height: 525 })
    expect(resized(window, { share: 60, heightOnly: false }, area, min)).toMatchObject({ width: 864, height: 525 })
    // The whole screen, without the margin.
    expect(resized(window, { share: 100, heightOnly: false }, area, min)).toEqual(area)
  })

  it('stays on screen and no smaller than the minimum', () => {
    expect(resized(window, { width: 2000, height: 2000 }, area, min)).toEqual({
      x: EDGE_MARGIN,
      y: 25 + EDGE_MARGIN,
      width: 1440 - 2 * EDGE_MARGIN,
      height: 875 - 2 * EDGE_MARGIN,
    })
    expect(resized(window, { width: 100, height: 100 }, area, min)).toMatchObject({ width: 360, height: 320 })
  })

  it('steps 10% bigger, or back as much smaller', () => {
    const bigger = stepped(window, 1, 0.1, area, min)
    expect(bigger).toMatchObject({ width: 484, height: 638 })
    expect(stepped(bigger, -1, 0.1, area, min)).toMatchObject({ width: 440, height: 580 })
  })
})

describe('screensKey', () => {
  it('is the same for the same screens in any order', () => {
    const a = { x: 0, y: 0, width: 1440, height: 900 }
    const b = { x: 1440, y: 0, width: 2560, height: 1440 }
    expect(screensKey([a, b])).toBe(screensKey([b, a]))
    expect(screensKey([a])).not.toBe(screensKey([a, b]))
  })
})

describe('morphFrame', () => {
  it('draws around both windows, with room for the shadow', () => {
    const small = { x: 500, y: 200, width: 400, height: 500 }
    const big = { x: 300, y: 100, width: 800, height: 700 }
    expect(morphFrame(small, big, 40)).toEqual({
      frame: { x: 260, y: 60, width: 880, height: 780 },
      from: { x: 240, y: 140, width: 400, height: 500 },
      to: { x: 40, y: 40, width: 800, height: 700 },
    })
  })

  it('covers both when a screen edge kept them apart', () => {
    const { frame, from, to } = morphFrame(
      { x: 0, y: 0, width: 100, height: 100 },
      { x: 50, y: 80, width: 100, height: 100 },
      0,
    )
    expect(frame).toEqual({ x: 0, y: 0, width: 150, height: 180 })
    expect(from).toEqual({ x: 0, y: 0, width: 100, height: 100 })
    expect(to).toEqual({ x: 50, y: 80, width: 100, height: 100 })
  })
})

describe('nudged', () => {
  // A laptop, with a shorter monitor to its right, its top level with the laptop's.
  const laptop = { x: 0, y: 25, width: 1440, height: 875 }
  const monitor = { x: 1440, y: 25, width: 1920, height: 600 }
  const window = { x: 500, y: 200, width: 440, height: 580 }

  it('moves it the whole step when there’s room', () => {
    expect(nudged(window, 20, 0, [laptop])).toEqual({ ...window, x: 520 })
    expect(nudged(window, 0, -100, [laptop])).toEqual({ ...window, y: 100 })
  })

  it('stops flush against the edge of the usable screen', () => {
    expect(nudged({ ...window, x: 10 }, -20, 0, [laptop])).toEqual({ ...window, x: 0 })
    expect(nudged({ ...window, y: 30 }, 0, -20, [laptop])).toEqual({ ...window, y: 25 })
    // Already there, it stays.
    expect(nudged({ ...window, x: 0 }, -20, 0, [laptop])).toEqual({ ...window, x: 0 })
  })

  it('crosses onto a screen that carries on past the edge', () => {
    const atEdge = { ...window, x: 1000, y: 25 }
    expect(nudged(atEdge, 100, 0, [laptop, monitor])).toEqual({ ...atEdge, x: 1100 })
    // Too low to fit on the shorter monitor, it stops at the laptop's edge.
    const low = { ...window, x: 990, y: 300 }
    expect(nudged(low, 20, 0, [laptop, monitor])).toEqual({ ...low, x: 1000 })
  })

  it('moves one you’ve dragged partly off back on, or along the edge, but no further off', () => {
    const off = { ...window, x: 1300 }
    expect(nudged(off, 20, 0, [laptop])).toEqual(off)
    expect(nudged(off, -20, 0, [laptop])).toEqual({ ...off, x: 1280 })
    expect(nudged(off, 0, 100, [laptop])).toEqual({ ...off, y: 300 })
    // Along the edge, it still stops at the bottom.
    expect(nudged({ ...off, y: 310 }, 0, 20, [laptop])).toEqual({ ...off, y: 320 })
  })
})

describe('placedAt', () => {
  const area = { x: 0, y: 25, width: 1440, height: 875 }
  const window = { x: 500, y: 200, width: 440, height: 580 }

  it('takes the middle of an edge (Liam: "middle left")', () => {
    expect(placedAt(window, 'left', area)).toEqual({ ...window, x: EDGE_MARGIN, y: 173 })
    expect(placedAt(window, 'right', area)).toEqual({ ...window, x: 1440 - EDGE_MARGIN - 440, y: 173 })
    expect(placedAt(window, 'top', area)).toEqual({ ...window, x: 500, y: 25 + EDGE_MARGIN })
    expect(placedAt(window, 'bottom', area)).toEqual({ ...window, x: 500, y: 900 - EDGE_MARGIN - 580 })
  })

  it('takes a corner or the middle', () => {
    expect(placedAt(window, 'bottom-right', area)).toEqual({ ...window, x: 976, y: 296 })
    expect(placedAt(window, 'top-left', area)).toEqual({ ...window, x: EDGE_MARGIN, y: 25 + EDGE_MARGIN })
    expect(placedAt(window, 'centre', area)).toEqual({ ...window, x: 500, y: 173 })
  })

  it('shrinks one too big for the screen', () => {
    const big = { ...window, height: 2000 }
    expect(placedAt(big, 'top-left', area)).toEqual({ ...big, x: EDGE_MARGIN, y: 25 + EDGE_MARGIN, height: 875 - 48 })
  })
})

describe('snapped', () => {
  // The laptop's usable screen under the menu bar, and a monitor to its right, lower down.
  const laptop = { x: 0, y: 25, width: 1440, height: 875 }
  const monitor = { x: 1440, y: 200, width: 1920, height: 1080 }
  // Under half the laptop each way, so every place is a stop.
  const window = { x: 0, y: 0, width: 440, height: 400 }
  const at = (place: Parameters<typeof placedAt>[1], area = laptop, size = window) => placedAt(size, place, area)

  it('steps from the middle to the middle of an edge, then on round to a corner', () => {
    expect(snapped(at('centre'), 'left', [laptop])).toEqual(at('left'))
    expect(snapped(at('left'), 'up', [laptop])).toEqual(at('top-left'))
    expect(snapped(at('top-left'), 'right', [laptop])).toEqual(at('top'))
    expect(snapped(at('top'), 'right', [laptop])).toEqual(at('top-right'))
    expect(snapped(at('top-right'), 'down', [laptop])).toEqual(at('right'))
    expect(snapped(at('right'), 'down', [laptop])).toEqual(at('bottom-right'))
    expect(snapped(at('bottom-right'), 'left', [laptop])).toEqual(at('bottom'))
    expect(snapped(at('bottom'), 'up', [laptop])).toEqual(at('centre'))
  })

  it('stays at the last place on a side with no screen past it', () => {
    expect(snapped(at('left'), 'left', [laptop])).toEqual(at('left'))
    expect(snapped(at('top-right'), 'up', [laptop])).toEqual(at('top-right'))
  })

  it("from somewhere else goes to the nearest place that way, lining up across, and doesn't go back", () => {
    // Just left of the middle, a little high: right goes to the middle, not past it.
    expect(snapped({ ...window, x: 480, y: 160 }, 'right', [laptop])).toEqual(at('centre'))
    // Just right of the middle: right goes on to the right edge.
    expect(snapped({ ...window, x: 520, y: 160 }, 'right', [laptop])).toEqual(at('right'))
    // Flush right after nudges, past the last place: right lines it up there, 24 pt in.
    expect(snapped({ ...window, x: 1000, y: 420 }, 'right', [laptop])).toEqual(at('bottom-right'))
  })

  it('crosses onto the screen beyond, at the place on its near side in the same row', () => {
    expect(snapped(at('top-right'), 'right', [laptop, monitor])).toEqual(at('top-left', monitor))
    expect(snapped(at('right'), 'right', [laptop, monitor])).toEqual(at('left', monitor))
    expect(snapped(at('left', monitor), 'left', [laptop, monitor])).toEqual(at('right'))
    // Nothing above the monitor, so up from its top stays.
    expect(snapped(at('top', monitor), 'up', [laptop, monitor])).toEqual(at('top', monitor))
  })

  it('of two screens stacked past the edge, crosses to the one most level with it', () => {
    const upper = { x: 1440, y: -500, width: 1920, height: 1000 }
    const lower = { x: 1440, y: 500, width: 1920, height: 1000 }
    // At the laptop's bottom right, from y 476 to 876: mostly beside the lower one, whatever the order.
    expect(snapped(at('bottom-right'), 'right', [laptop, upper, lower])).toEqual(at('bottom-left', lower))
    expect(snapped(at('bottom-right'), 'right', [laptop, lower, upper])).toEqual(at('bottom-left', lower))
    // At its top right, from y 49 to 449: more of it is beside the upper one.
    expect(snapped(at('top-right'), 'right', [laptop, lower, upper])).toEqual(at('top-left', upper))
  })

  it("doesn't count a screen above or below as beside it", () => {
    const above = { x: 3000, y: -1000, width: 1920, height: 1025 }
    expect(snapped(at('right'), 'right', [laptop, above])).toEqual(at('right'))
  })

  it('works out its screen from where most of it is, or the nearest', () => {
    // Mostly on the laptop, a little on the monitor: left goes to the laptop's right edge.
    expect(snapped({ ...at('right'), x: 1100 }, 'left', [laptop, monitor])).toEqual(at('right'))
    // Mostly on the monitor, left of its first place: left goes over to the laptop.
    expect(snapped({ ...at('right'), x: 1300 }, 'left', [laptop, monitor])).toEqual(at('top-right'))
    // On no screen, off the laptop's left: right brings it on at the left.
    const off = { ...window, x: -900, y: 180 }
    expect(snapped(off, 'right', [laptop, monitor])).toEqual(at('left'))
  })

  it('skips the middle going up or down when it is over half the screen tall', () => {
    const tall = { ...window, height: 500 }
    const on = (place: Parameters<typeof placedAt>[1], area = laptop) => at(place, area, tall)
    expect(snapped(on('top-left'), 'down', [laptop])).toEqual(on('bottom-left'))
    expect(snapped(on('bottom-left'), 'up', [laptop])).toEqual(on('top-left'))
    // Narrow, so across it still stops in the middle.
    expect(snapped(on('top-left'), 'right', [laptop])).toEqual(on('top'))
    // Put in the middle row by ⌘K: across keeps the row, up or down leaves it.
    expect(snapped(on('left'), 'right', [laptop])).toEqual(on('centre'))
    expect(snapped(on('left'), 'down', [laptop])).toEqual(on('bottom-left'))
    expect(snapped(on('left'), 'up', [laptop])).toEqual(on('top-left'))
    // Under half the monitor, so there the middle is back.
    expect(snapped(on('bottom-right'), 'right', [laptop, monitor])).toEqual(on('bottom-left', monitor))
    expect(snapped(on('bottom-left', monitor), 'up', [laptop, monitor])).toEqual(on('left', monitor))
  })

  it('skips both middles when it is over half the screen each way', () => {
    const big = { ...window, width: 980, height: 700 }
    const on = (place: Parameters<typeof placedAt>[1]) => at(place, laptop, big)
    expect(snapped(on('top-left'), 'right', [laptop])).toEqual(on('top-right'))
    expect(snapped(on('top-right'), 'down', [laptop])).toEqual(on('bottom-right'))
    expect(snapped(on('bottom-right'), 'left', [laptop])).toEqual(on('bottom-left'))
    expect(snapped(on('centre'), 'left', [laptop])).toEqual(on('left'))
  })

  it('keeps the middle at exactly half', () => {
    const half = { ...window, height: 875 / 2 }
    expect(snapped(at('top-left', laptop, half), 'down', [laptop])).toEqual(at('left', laptop, half))
  })
})

describe('glidedTo', () => {
  const from = { x: 0, y: 0, width: 400, height: 500 }
  const to = { x: 1000, y: 200, width: 400, height: 500 }

  it('starts and ends in place, easing out', () => {
    expect(glidedTo(from, to, 0)).toEqual(from)
    expect(glidedTo(from, to, 1)).toEqual(to)
    expect(glidedTo(from, to, 2)).toEqual(to)
    expect(glidedTo(from, to, 0.5).x).toBe(875)
  })
})
