/** Where the window goes on screen. Pure, so it can be tested; main/window.ts does the moving. */

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** How far the window keeps from the screen's edges when it opens, so it never sits flush with one. */
export const EDGE_MARGIN = 12

/**
 * Keeps a rectangle inside the screen's usable area, `margin` clear of its edges, shrinking it if
 * it's too big.
 */
export function clamp(rect: Rect, area: Rect, margin = EDGE_MARGIN): Rect {
  const inner = {
    x: area.x + margin,
    y: area.y + margin,
    width: area.width - 2 * margin,
    height: area.height - 2 * margin,
  }
  const width = Math.min(rect.width, inner.width)
  const height = Math.min(rect.height, inner.height)
  return {
    width,
    height,
    x: Math.max(inner.x, Math.min(rect.x, inner.x + inner.width - width)),
    y: Math.max(inner.y, Math.min(rect.y, inner.y + inner.height - height)),
  }
}
