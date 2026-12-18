/**
 * Moving the window from the keyboard (Liam): ⌃⌘ and an arrow nudge it, ⇧ for a bigger step, and
 * ⌘K's "Move window…" sends it to an edge, a corner or the middle of its screen.
 * main/window.ts moves it; core/window/placement.ts does the sums.
 */

export type WindowPlace =
  'left' | 'right' | 'top' | 'bottom' | 'centre' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

/** The places ⌘K offers, in its order. */
export const WINDOW_PLACE_NAMES: Record<WindowPlace, string> = {
  left: 'Left edge',
  right: 'Right edge',
  top: 'Top edge',
  bottom: 'Bottom edge',
  centre: 'Centre',
  'top-left': 'Top left corner',
  'top-right': 'Top right corner',
  'bottom-left': 'Bottom left corner',
  'bottom-right': 'Bottom right corner',
}

export const isWindowPlace = (value: unknown): value is WindowPlace =>
  typeof value === 'string' && Object.hasOwn(WINDOW_PLACE_NAMES, value)

export type NudgeDirection = 'left' | 'right' | 'up' | 'down'

/** How far ⌃⌘ and an arrow move it, in points, and with ⇧. */
export const NUDGE = 20
export const BIG_NUDGE = 100

/** The step `direction` makes, in points across and down. */
export function nudgeStep(direction: NudgeDirection, far: boolean): [number, number] {
  const size = far ? BIG_NUDGE : NUDGE
  if (direction === 'left') return [-size, 0]
  if (direction === 'right') return [size, 0]
  return [0, direction === 'up' ? -size : size]
}
