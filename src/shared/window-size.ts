/**
 * The window's size from the keyboard (12.17): Small, Medium and Large for the small and the
 * expanded window, or a share of the screen. main/window.ts applies one (core/window/placement.ts
 * does the sums); ⌘K's "Window size: …" and "size 60%" pick one.
 */

export type WindowPreset = 'small' | 'medium' | 'large'
export type WindowSize = { preset: WindowPreset } | { share: number }

/** Width and height of each preset, for the small and the expanded window. Medium is the size it starts at. */
export const WINDOW_PRESETS: Record<'compact' | 'expanded', Record<WindowPreset, [number, number]>> = {
  compact: { small: [400, 520], medium: [440, 580], large: [520, 760] },
  expanded: { small: [860, 600], medium: [980, 700], large: [1240, 860] },
}

/** The shares of the screen ⌘K offers, in %. A share of the small window is its height only. */
export const WINDOW_SHARES = [50, 60, 70, 80, 90]

/** How much each ⌃⌘= or ⌃⌘− grows or shrinks it. */
export const WINDOW_STEP = 0.1

export const PRESET_NAMES: Record<WindowPreset, string> = { small: 'Small', medium: 'Medium', large: 'Large' }

/** "Large", "60% of the screen". */
export const windowSizeName = (size: WindowSize): string =>
  'preset' in size ? PRESET_NAMES[size.preset] : `${size.share}% of the screen`

/**
 * "size 60%", "size 60", "window size large": the size typed straight into ⌘K, or null. A share
 * runs from 30% to 100%.
 */
export function typedWindowSize(query: string): WindowSize | null {
  const match = /^\s*(?:window\s+)?size\s+(\S+)\s*$/i.exec(query)
  if (!match) return null
  const word = match[1]!.toLowerCase()
  if (word === 'small' || word === 'medium' || word === 'large') return { preset: word }
  const share = /^(\d{2,3})%?$/.exec(word)
  if (!share) return null
  const value = Number(share[1])
  return value >= 30 && value <= 100 ? { share: value } : null
}
