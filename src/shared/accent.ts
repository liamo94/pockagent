import { contrast, hex, mix, over, parseColour, round, type Rgba } from './colour'

/**
 * Your own accent colour on top of a theme (Settings → Appearance): the theme's own, your Mac's,
 * or any colour, saved as "theme", "mac" or "#rrggbb".
 */
export type Accent = 'theme' | 'mac' | `#${string}`

export const ACCENT_PATTERN = /^(theme|mac|#[0-9a-f]{6})$/i

/** Every variable `accentVariables` can set, to clear them when the accent goes back to the theme's. */
export const ACCENT_VARIABLES = [
  '--brand',
  '--on-brand',
  '--brand-text',
  '--ring',
  '--primary',
  '--primary-foreground',
  '--switch-on',
  '--switch-thumb-on',
  '--accent',
  '--accent-foreground',
  '--user-bubble',
]

export const WHITE: Rgba = [255, 255, 255, 1]
export const BLACK: Rgba = [0, 0, 0, 1]
/** Dark text on a light accent: the themes' near-black. */
const INK: Rgba = [23, 23, 23, 1]

/** What the accent's colours are worked out against: the theme's surfaces, in light or dark. */
export interface AccentSurfaces {
  card: string
  background: string
  foreground: string
  dark: boolean
  /**
   * The theme's buttons, switches and selection take its brand colour (every theme but
   * pockagent's, where they're black or white and grey, and only the send button, focus and the
   * open chat's bar are red).
   */
  fills: boolean
}

/**
 * The theme's variables an accent colour replaces, each worked out so it still passes WCAG AA.
 * The send button's icon is white, or near-black on a light accent (3:1, as an icon needs). A
 * button with words on it, and the accent as text, are moved toward black or white until they're
 * 4.5:1, as the themes darken their own colours by hand. Null for a colour it can't read.
 */
export function accentVariables(colour: string, surfaces: AccentSurfaces): Record<string, string> | null {
  const brand = parseColour(colour)
  const card = parseColour(surfaces.card)
  const background = parseColour(surfaces.background)
  if (!brand || brand[3] !== 1 || !card || !background) return null
  const page = over(background, surfaces.dark ? BLACK : WHITE)
  const solidCard = over(card, page)
  const onBrand = contrast(WHITE, brand) >= 3 ? WHITE : INK
  const text = readableOn(brand, [solidCard, page], surfaces.dark)
  const vars: Record<string, string> = {
    '--brand': hex(brand),
    '--on-brand': hex(onBrand),
    '--brand-text': hex(text),
    '--ring': hex(text),
  }
  if (!surfaces.fills) return vars
  const tint = (amount: number): string => hex(mix(solidCard, brand, amount))
  const button = until(brand, onBrand === WHITE ? BLACK : WHITE, (c) => contrast(onBrand, c))
  return {
    ...vars,
    '--primary': hex(button),
    '--primary-foreground': hex(onBrand),
    // A switch's track needs 3:1 against the card, as text's colour has.
    '--switch-on': hex(text),
    '--switch-thumb-on': hex(contrast(WHITE, text) >= contrast(INK, text) ? WHITE : INK),
    '--accent': tint(surfaces.dark ? 0.18 : 0.14),
    '--accent-foreground': surfaces.foreground,
    '--user-bubble': tint(surfaces.dark ? 0.15 : 0.12),
  }
}

/** `colour` as text: moved toward black (light) or white (dark) until it's 4.5:1 on each of `on`. */
export function readableOn(colour: Rgba, on: Rgba[], dark: boolean): Rgba {
  return until(colour, dark ? WHITE : BLACK, (c) => Math.min(...on.map((s) => contrast(c, s))))
}

/** `colour` moved toward `toward` in small steps until `score` reaches 4.5:1. */
function until(colour: Rgba, toward: Rgba, score: (c: Rgba) => number): Rgba {
  let moved = colour
  for (let step = 1; score(moved) < 4.5 && step <= 20; step++) moved = round(mix(colour, toward, step / 20))
  return moved
}
