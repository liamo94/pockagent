import { z } from 'zod'
import { ACCENT_PATTERN, ACCENT_VARIABLES, BLACK, WHITE, accentVariables, readableOn, type Accent } from './accent'
import { contrast, css, hex, mix, over, parseColour, round, type Rgba } from './colour'
import { THEMES, THEME_IDS, THEME_NAMES, type ThemeId } from './themes'

/**
 * Your own themes (Settings → Appearance → +): a name, a theme to start from, and an accent,
 * background tint and link colour laid over it. Every colour that depends on them is worked out
 * here, so the theme stays readable whatever you pick; setting each colour yourself waits for
 * theme files (ROADMAP → Later).
 */
export const customThemeSchema = z.object({
  id: z.string().regex(/^own-[\w-]+$/),
  name: z.string().trim().min(1).max(40),
  base: z.enum(THEME_IDS),
  accent: z
    .string()
    .regex(ACCENT_PATTERN)
    .transform((a) => a.toLowerCase() as Accent),
  /** "none", or a colour the window and cards lean toward. */
  tint: z
    .string()
    .regex(/^(none|#[0-9a-f]{6})$/i)
    .transform((t) => t.toLowerCase()),
  /** "theme" for the theme's own links, or a colour. */
  link: z
    .string()
    .regex(/^(theme|#[0-9a-f]{6})$/i)
    .transform((l) => l.toLowerCase()),
})

export type CustomTheme = z.output<typeof customThemeSchema>

/** Saved themes, each kept or dropped on its own, so one that can't be read loses only itself. */
export const customThemesSchema = z
  .array(z.unknown())
  .transform((list) => list.flatMap((t) => customThemeSchema.safeParse(t).data ?? []))

export const isBuiltIn = (id: string): id is ThemeId => (THEME_IDS as readonly string[]).includes(id)

/** The tints Background offers before a colour of your own. */
export const TINTS = { warm: '#f0a040', cool: '#4f8fe8' } as const

/** What the page is drawn with: a built-in theme's CSS, and what's laid over it. */
export interface Look {
  base: ThemeId
  accent: Accent
  tint: string
  link: string
}

/** The look for the chosen theme, a built-in one (with Accent colour on top) or one of yours. */
export function lookOf(theme: string, accent: Accent, customs: readonly CustomTheme[]): Look {
  const own = customs.find((t) => t.id === theme)
  if (own) return { base: own.base, accent: own.accent, tint: own.tint, link: own.link }
  return { base: isBuiltIn(theme) ? theme : 'pockagent', accent, tint: 'none', link: 'theme' }
}

export function themeName(theme: string, customs: readonly CustomTheme[]): string {
  return customs.find((t) => t.id === theme)?.name ?? (isBuiltIn(theme) ? THEME_NAMES[theme] : THEME_NAMES.pockagent)
}

/** The colour that stands for a theme: its dot in ⌘K and the accent's swatch. */
export function themeColour(look: Look, macAccent: string | null): string {
  const own = THEMES.find((t) => t.id === look.base)!.colour
  if (look.accent === 'mac') return macAccent ?? own
  return look.accent === 'theme' ? own : look.accent
}

/** `name`, or "name 2" when that's taken, kept to 40 characters. */
export function freeThemeName(customs: readonly CustomTheme[], name = 'My theme'): string {
  const names = new Set(customs.map((t) => t.name))
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? '' : ` ${n}`
    const candidate = name.slice(0, 40 - suffix.length).trimEnd() + suffix
    if (!names.has(candidate)) return candidate
  }
}

/**
 * The surfaces a tint leans toward it, and by how much in light and dark: the window most, cards
 * and fields less, so they still stand apart from it.
 */
const TINTED: [string, number, number][] = [
  ['background', 0.08, 0.08],
  ['card', 0.04, 0.06],
  ['popover', 0.04, 0.06],
  ['muted', 0.06, 0.08],
  ['secondary', 0.06, 0.08],
  ['pressed', 0.08, 0.1],
  ['code-bg', 0.04, 0.06],
]

/**
 * What must still pass on the tinted surfaces: text 4.5:1, a field's edge and an off switch 3:1.
 * The accent's colours are worked out against them afterwards.
 */
const MUST_PASS: [string, string, number][] = [
  ['foreground', 'background', 4.5],
  ['foreground', 'card', 4.5],
  ['foreground', 'muted', 4.5],
  ['muted-foreground', 'background', 4.5],
  ['muted-foreground', 'card', 4.5],
  ['muted-foreground', 'muted', 4.5],
  ['destructive', 'card', 4.5],
  ['link', 'card', 4.5],
  ['input', 'card', 3],
  ['switch-off', 'card', 3],
]

/** Every variable `lookVariables` can set, to clear them before it works them out again. */
export const LOOK_VARIABLES = [...ACCENT_VARIABLES, ...TINTED.map(([name]) => `--${name}`), '--link']

/**
 * The variables a look sets over its base theme, worked out from the base's own (`read` gives one
 * as the page has it). The tint goes first, halved until the theme's text still passes on it;
 * then the accent and links are worked out against the tinted surfaces. An accent of "theme" on a
 * tinted look is the base's own colour, worked out again since its text was darkened for the
 * untinted card.
 */
export function lookVariables(
  look: Look,
  read: (name: string) => string,
  dark: boolean,
  macAccent: string | null,
): Record<string, string> {
  const vars: Record<string, string> = {}
  const tint = look.tint === 'none' ? null : parseColour(look.tint)
  if (tint) Object.assign(vars, tintVariables(tint, read, dark))
  const value = (name: string): string => vars[`--${name}`] ?? read(`--${name}`)
  // The base's own colour when there's no other: on a tint, its text was darkened for the untinted card.
  const own = tint ? value('brand') : null
  const colour = look.accent === 'mac' ? (macAccent ?? own) : look.accent !== 'theme' ? look.accent : own
  if (colour) {
    const fills = THEMES.find((t) => t.id === look.base)!.fills
    const surfaces = {
      card: value('card'),
      background: value('background'),
      foreground: value('foreground'),
      dark,
      fills,
    }
    Object.assign(vars, accentVariables(colour, surfaces))
  }
  const link = look.link === 'theme' ? null : parseColour(look.link)
  const page = solidPage(value('background'), dark)
  const card = page && parseColour(value('card'))
  if (link && page && card) vars['--link'] = hex(readableOn(link, [over(card, page), page], dark))
  return vars
}

function solidPage(background: string, dark: boolean): Rgba | null {
  const colour = parseColour(background)
  return colour && over(colour, dark ? BLACK : WHITE)
}

function tintVariables(tint: Rgba, read: (name: string) => string, dark: boolean): Record<string, string> {
  const surfaces = TINTED.flatMap(([name, light, darkAmount]) => {
    const colour = parseColour(read(`--${name}`))
    return colour ? [{ name, colour, amount: dark ? darkAmount : light }] : []
  })
  for (let scale = 1; scale > 0.1; scale /= 2) {
    const tinted = Object.fromEntries(surfaces.map((s) => [s.name, round(mix(s.colour, tint, s.amount * scale))]))
    if (passes(tinted, read, dark)) {
      return Object.fromEntries(Object.entries(tinted).map(([name, colour]) => [`--${name}`, css(colour)]))
    }
  }
  return {}
}

/** Whether the theme's text still reads on these tinted surfaces. */
function passes(tinted: Record<string, Rgba>, read: (name: string) => string, dark: boolean): boolean {
  const page = tinted.background && over(tinted.background, dark ? BLACK : WHITE)
  if (!page) return false
  const solid = (name: string): Rgba | null => {
    if (name === 'background') return page
    const colour = tinted[name] ?? parseColour(read(`--${name}`))
    return colour && over(colour, page)
  }
  return MUST_PASS.every(([text, on, min]) => {
    const under = solid(on)
    const colour = parseColour(read(`--${text}`))
    return !under || !colour || contrast(over(colour, under), under) >= min
  })
}
