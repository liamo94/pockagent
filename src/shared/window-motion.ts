/**
 * How the window opens and hides (12.12), like Spotlight. Electron can't scale a window, so main
 * fades the window itself (its blur and shadow too, `setOpacity`) while the UI scales the content
 * inside it from where it came. With Reduce Motion it only fades.
 */

/** Opening: fades in while growing from 96% to full size, easing out. */
export const OPEN_MS = 150
export const OPEN_SCALE = 0.96
/** Hiding is quicker: fades out while shrinking to 98%, speeding up as it goes. */
export const HIDE_MS = 100
export const HIDE_SCALE = 0.98

export interface Point {
  x: number
  y: number
}

/** The window's opacity `t` of the way (0 to 1) through a fade: easing out when it opens, in when it hides. */
export function fadeOpacity(from: number, to: number, t: number): number {
  const p = Math.min(1, Math.max(0, t))
  const eased = to > from ? 1 - (1 - p) ** 3 : p * p
  return from + (to - from) * eased
}

/**
 * Where the content grows from, in the window's own points: `from` (the cursor, or the menu bar
 * icon's foot) kept inside the window, or its centre when it came from nowhere in particular.
 */
export function growOrigin(window: { x: number; y: number; width: number; height: number }, from: Point | null): Point {
  if (!from) return { x: Math.round(window.width / 2), y: Math.round(window.height / 2) }
  const inside = (value: number, size: number): number => Math.round(Math.min(size, Math.max(0, value)))
  return { x: inside(from.x - window.x, window.width), y: inside(from.y - window.y, window.height) }
}

/**
 * ⌘⇧E's morph (Liam's list): the empty panel grows or shrinks to its new size in this long,
 * settling gently at the end, after the content fades out (main's FADE_OUT_MS) and before the new
 * layout fades in (App.tsx).
 */
export const MORPH_MS = 220
export const MORPH_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)'
