/** Where the window goes on screen. Pure, so it can be tested; main/window.ts does the moving. */

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** How far the window keeps from the screen's edges when it opens, so it never sits flush with one. */
export const EDGE_MARGIN = 24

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

/**
 * The window at `size` (12.17), keeping its centre where it is, inside the screen and no smaller
 * than `min`. `size` is a preset's width and height, or a share of the screen: of the expanded
 * window's width and height, but only of the small window's height, so it stays a column.
 */
export function resized(
  current: Rect,
  size: { width: number; height: number } | { share: number; heightOnly: boolean },
  area: Rect,
  min: [number, number],
): Rect {
  const target =
    'share' in size
      ? {
          width: size.heightOnly ? current.width : Math.round((area.width * size.share) / 100),
          height: Math.round((area.height * size.share) / 100),
        }
      : size
  const width = Math.max(min[0], target.width)
  const height = Math.max(min[1], target.height)
  const centred = {
    x: Math.round(current.x + (current.width - width) / 2),
    y: Math.round(current.y + (current.height - height) / 2),
    width,
    height,
  }
  // A share of 100% is the whole usable screen, so no margin to keep there.
  return clamp(centred, area, 'share' in size && size.share >= 100 ? 0 : EDGE_MARGIN)
}

/**
 * One step bigger (`direction` 1) or smaller (-1) about its centre, as ⌃⌘= and ⌃⌘− do (12.17):
 * `step` (0.1) bigger, or as much smaller, so a step each way comes back to the same size.
 */
export function stepped(current: Rect, direction: 1 | -1, step: number, area: Rect, min: [number, number]): Rect {
  const factor = direction > 0 ? 1 + step : 1 / (1 + step)
  const size = { width: Math.round(current.width * factor), height: Math.round(current.height * factor) }
  return resized(current, size, area, min)
}

/**
 * The screens as they're arranged, as a key: "Where you left it" (12.17) remembers a place for
 * each arrangement, so the window you left on a monitor that's gone opens where it was on the
 * laptop's own screen.
 */
export const screensKey = (screens: Rect[]): string =>
  screens
    .map((s) => `${s.x},${s.y},${s.width}x${s.height}`)
    .sort()
    .join(';')

/**
 * Where ⌘⇧E's morph is drawn (Liam's list): one rectangle on screen around the window before and
 * after, `margin` bigger all round for the shadow, with both in its own points.
 */
export function morphFrame(from: Rect, to: Rect, margin: number): { frame: Rect; from: Rect; to: Rect } {
  const x = Math.min(from.x, to.x) - margin
  const y = Math.min(from.y, to.y) - margin
  const right = Math.max(from.x + from.width, to.x + to.width) + margin
  const bottom = Math.max(from.y + from.height, to.y + to.height) + margin
  const inside = (rect: Rect): Rect => ({ ...rect, x: rect.x - x, y: rect.y - y })
  return { frame: { x, y, width: right - x, height: bottom - y }, from: inside(from), to: inside(to) }
}
