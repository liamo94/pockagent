/**
 * Moving the window from the keyboard (Liam): ⌃⌘ and an arrow nudge it, ⇧ for a bigger step. Its
 * screen has nine places, 3 × 3: ⌥⌃⌘ and an arrow step between them, and ⌘K's "Move window…"
 * sends it to one.
 * main/window.ts moves it; core/window/placement.ts does the sums.
 */

export type WindowPlace =
  'left' | 'right' | 'top' | 'bottom' | 'centre' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

/** The places ⌘K offers, in its order: across the top, the middle, then the bottom (Liam's names). */
export const WINDOW_PLACE_NAMES: Record<WindowPlace, string> = {
  'top-left': 'Top left',
  top: 'Top middle',
  'top-right': 'Top right',
  left: 'Middle left',
  centre: 'Centre',
  right: 'Middle right',
  'bottom-left': 'Bottom left',
  bottom: 'Bottom middle',
  'bottom-right': 'Bottom right',
}

/** A place's column and row in the 3 × 3, from 0 at the top left. */
export function placeCell(place: WindowPlace): [number, number] {
  const column = place.endsWith('left') ? 0 : place.endsWith('right') ? 2 : 1
  const row = place.startsWith('top') ? 0 : place.startsWith('bottom') ? 2 : 1
  return [column, row]
}

/** What else finds a place in "Move window…": the words its old names had. */
export const placeWords = (place: WindowPlace): string =>
  place === 'centre' ? 'middle' : place.includes('-') ? 'corner' : 'edge'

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
