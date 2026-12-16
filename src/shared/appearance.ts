/**
 * Appearance settings (12.18): the text size ⌘+ and ⌘− step through, the font messages are set
 * in, and how dense lists are. styles.css applies them (`--text-scale`, `data-message-font`,
 * `data-density` on the page).
 */

/** The text sizes ⌘+ and ⌘− step through, in % of the usual. ⌘0 goes back to 100. */
export const TEXT_SIZES = [90, 100, 110, 120, 130, 140]

/** The next size up (1) or down (-1) from `current`, or null when there's none that way. */
export function nextTextSize(current: number, direction: 1 | -1): number | null {
  const next = direction > 0 ? TEXT_SIZES.find((size) => size > current) : TEXT_SIZES.findLast((size) => size < current)
  return next ?? null
}

export type MessageFont = 'system' | 'rounded' | 'serif'
export const MESSAGE_FONT_NAMES: Record<MessageFont, string> = { system: 'System', rounded: 'Rounded', serif: 'Serif' }

export type Density = 'comfortable' | 'compact'
export const DENSITY_NAMES: Record<Density, string> = { comfortable: 'Comfortable', compact: 'Compact' }

/** What clicking into another app does to the window (Liam's list). */
export const CLICK_AWAY_NAMES: Record<'small' | 'hide' | 'keep', string> = {
  small: 'Hide the small window',
  hide: 'Always hide',
  keep: 'Keep it open',
}
