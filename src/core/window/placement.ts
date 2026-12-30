import { placeCell, type NudgeDirection, type WindowPlace } from '@shared/window-move'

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

/** How much of `rect` lies on `area`, in square points. */
const overlap = (rect: Rect, area: Rect): number =>
  Math.max(0, Math.min(rect.x + rect.width, area.x + area.width) - Math.max(rect.x, area.x)) *
  Math.max(0, Math.min(rect.y + rect.height, area.y + area.height) - Math.max(rect.y, area.y))

/** How much of `rect` is on the screens' usable areas. Screens don't overlap, so their shares add up. */
const shown = (rect: Rect, areas: Rect[]): number => areas.reduce((sum, area) => sum + overlap(rect, area), 0)

/**
 * The window `dx` and `dy` points along, as ⌃⌘ and an arrow move it (Liam). It goes as far as it
 * can and stops at a screen's edge, right up to it: no margin, so it can sit flush. Where another
 * screen carries on past that edge, it crosses onto it. One you've dragged partly off a screen can
 * come back on or slide along the edge, but goes no further off.
 */
export function nudged(current: Rect, dx: number, dy: number, areas: Rect[]): Rect {
  const needed = Math.min(current.width * current.height, shown(current, areas))
  // A point at a time back from the whole step, to the furthest it can go.
  const steps = Math.max(Math.abs(dx), Math.abs(dy))
  for (let step = steps; step > 0; step--) {
    const moved = {
      ...current,
      x: current.x + Math.round((dx * step) / steps),
      y: current.y + Math.round((dy * step) / steps),
    }
    if (shown(moved, areas) >= needed) return moved
  }
  return current
}

/** The three places along one side of `area`: its start, middle and end, `margin` clear of the edges. */
function stops(start: number, length: number, size: number, margin: number): [number, number, number] {
  const near = start + margin
  const far = Math.max(near, start + length - margin - size)
  return [near, Math.round(near + (far - near) / 2), far]
}

/** Which of `stops` `value` is nearest. */
const nearest = (value: number, at: number[]): number =>
  at.reduce((best, stop, i) => (Math.abs(value - stop) < Math.abs(value - at[best]!) ? i : best), 0)

/** Its size, shrunk to fit inside `area` if it's too big, as `clamp` does. */
const fitted = (current: Rect, area: Rect, margin: number): Rect => ({
  ...current,
  width: Math.min(current.width, area.width - 2 * margin),
  height: Math.min(current.height, area.height - 2 * margin),
})

/** The window in column `column` and row `row` (0 to 2) of the 3 × 3 places on `area`. */
function cell(current: Rect, column: number, row: number, area: Rect, margin: number): Rect {
  const size = fitted(current, area, margin)
  return {
    ...size,
    x: stops(area.x, area.width, size.width, margin)[column]!,
    y: stops(area.y, area.height, size.height, margin)[row]!,
  }
}

/**
 * The window at `place` on its screen (⌘K's "Move window…"), keeping its size, `margin` clear of
 * the edges as when it opens. An edge is the middle of that edge (Liam: "middle left"), so it's
 * one of the nine places ⌃⇧⌘ and an arrow step between (`snapped`).
 */
export function placedAt(current: Rect, place: WindowPlace, area: Rect, margin = EDGE_MARGIN): Rect {
  const [column, row] = placeCell(place)
  return cell(current, column, row, area, margin)
}

/** The screen it's mostly on, or the nearest when it's on none. */
function screenOf(rect: Rect, areas: Rect[]): Rect | undefined {
  const centre = (r: Rect): [number, number] => [r.x + r.width / 2, r.y + r.height / 2]
  const distance = (area: Rect): number => {
    const [ax, ay] = centre(area)
    const [rx, ry] = centre(rect)
    return Math.hypot(ax - rx, ay - ry)
  }
  return [...areas].sort((a, b) => overlap(rect, b) - overlap(rect, a) || distance(a) - distance(b))[0]
}

/**
 * ⌃⇧⌘ and an arrow (Liam): the next of the screen's nine places that way, 3 × 3 like
 * `placedAt`'s, keeping its size, past the middle when it's over half the screen that way. From
 * somewhere else (a drag, a nudge) it goes to the nearest place that way, never back the other
 * way, and lines up with the nearest row or column across. From the last place on that side it
 * goes onto the screen beyond, at the place on its near side in the same row or column; with no
 * screen there it stays.
 */
export function snapped(current: Rect, direction: NudgeDirection, areas: Rect[], margin = EDGE_MARGIN): Rect {
  const area = screenOf(current, areas)
  if (!area) return current
  const across = direction === 'left' || direction === 'right'
  const forward = direction === 'right' || direction === 'down'
  const size = fitted(current, area, margin)
  const columns = stops(area.x, area.width, size.width, margin)
  const rows = stops(area.y, area.height, size.height, margin)
  // Where it is along the way it's going, and which row or column it's nearest across it.
  const along = across ? columns : rows
  const at = across ? current.x : current.y
  const line = across ? nearest(current.y, rows) : nearest(current.x, columns)
  const place = (index: number, onto: Rect): Rect =>
    across ? cell(current, index, line, onto, margin) : cell(current, line, index, onto, margin)
  // Over half the screen that way, the places either side already cover it all between them, so
  // the middle one is a short hop: skip it (Liam). Only the way it's going: the row or column
  // across it keeps its middle, and ⌘K's "Move window…" still goes there.
  const skip = (across ? size.width / area.width : size.height / area.height) > 0.5 ? 1 : -1
  // A point's slack, for a place rounded to the middle.
  const next = forward
    ? along.findIndex((stop, i) => i !== skip && stop > at + 1)
    : along.findLastIndex((stop, i) => i !== skip && stop < at - 1)
  if (next >= 0) return place(next, area)
  // The nearest, and of two side by side past the edge, the one most level with the window.
  const beyond = areas
    .filter((other) => other !== area && carriesOn(area, other, direction))
    .sort(
      (a, b) =>
        gap(area, a, direction) - gap(area, b, direction) ||
        level(current, b, direction) - level(current, a, direction),
    )[0]
  if (beyond) return place(forward ? 0 : 2, beyond)
  return place(forward ? 2 : 0, area)
}

/** Whether `other` carries on past `area`'s edge that way, beside it rather than above or below. */
function carriesOn(area: Rect, other: Rect, direction: NudgeDirection): boolean {
  const across = direction === 'left' || direction === 'right'
  const side = across
    ? Math.min(area.y + area.height, other.y + other.height) - Math.max(area.y, other.y)
    : Math.min(area.x + area.width, other.x + other.width) - Math.max(area.x, other.x)
  return side > 0 && gap(area, other, direction) >= 0
}

/** How much of the window's height (going across) or width (going up or down) `other` spans. */
function level(rect: Rect, other: Rect, direction: NudgeDirection): number {
  return direction === 'left' || direction === 'right'
    ? Math.min(rect.y + rect.height, other.y + other.height) - Math.max(rect.y, other.y)
    : Math.min(rect.x + rect.width, other.x + other.width) - Math.max(rect.x, other.x)
}

/** How far past `area`'s edge that way `other` starts, in points, give or take one; below 0 when it isn't past it. */
function gap(area: Rect, other: Rect, direction: NudgeDirection): number {
  if (direction === 'right') return other.x - (area.x + area.width) + 1
  if (direction === 'left') return area.x - (other.x + other.width) + 1
  if (direction === 'down') return other.y - (area.y + area.height) + 1
  return area.y - (other.y + other.height) + 1
}

/**
 * The window `t` of the way (0 to 1) through a glide from `from` to `to`, easing out, as a jump
 * (⌃⇧⌘ and an arrow, or ⌘K's "Move window…") slides it so you can see where it went.
 */
export function glidedTo(from: Rect, to: Rect, t: number): Rect {
  const p = Math.min(1, Math.max(0, t))
  const eased = 1 - (1 - p) ** 3
  const at = (a: number, b: number): number => Math.round(a + (b - a) * eased)
  return {
    x: at(from.x, to.x),
    y: at(from.y, to.y),
    width: at(from.width, to.width),
    height: at(from.height, to.height),
  }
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
