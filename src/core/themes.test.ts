import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { contrast, over, parseColour, type Rgba } from '@shared/colour'
import { lookVariables, TINTS } from '@shared/custom-themes'
import { THEMES } from '@shared/themes'

const dir = join(__dirname, '../renderer/src')

/** A theme's variables in light and in dark, `var(--x)` followed to its colour. */
function themeVariables(id: string): { light: Record<string, string>; dark: Record<string, string> } {
  const css = readFileSync(join(dir, `themes/${id}.css`), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const block = (selector: string): Record<string, string> => {
    const body = css.split(`${selector} {`)[1]?.split('}')[0] ?? ''
    return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]))
  }
  const light = block(`[data-theme='${id}']`)
  return { light, dark: { ...light, ...block(`[data-theme='${id}'].dark`) } }
}

function valueOf(vars: Record<string, string>, name: string): string {
  let value = vars[name]
  for (let m; value && (m = /^var\(--([\w-]+)\)$/.exec(value));) value = vars[m[1]!]
  return value ?? ''
}

function colourOf(vars: Record<string, string>, name: string): Rgba {
  const value = valueOf(vars, name)
  const colour = value ? parseColour(value) : null
  if (!colour) throw new Error(`--${name} is ${value}`)
  return colour
}

/** Text on what it sits on needs 4.5:1, a control's edge or an icon 3:1. */
const PAIRS: [string, string, number][] = [
  ['foreground', 'background', 4.5],
  ['foreground', 'card', 4.5],
  ['foreground', 'muted', 4.5],
  ['foreground', 'accent', 4.5],
  ['foreground', 'user-bubble', 4.5],
  ['muted-foreground', 'card', 4.5],
  ['muted-foreground', 'background', 4.5],
  ['muted-foreground', 'muted', 4.5],
  ['brand-text', 'card', 4.5],
  ['brand-text', 'background', 4.5],
  ['link', 'card', 4.5],
  ['destructive', 'card', 4.5],
  ['primary-foreground', 'primary', 4.5],
  ['accent-foreground', 'accent', 4.5],
  ['on-brand', 'brand', 3],
  ['input', 'card', 3],
  ['switch-off', 'card', 3],
  ['switch-on', 'card', 3],
  ['ring', 'card', 3],
  ['switch-thumb-on', 'switch-on', 3],
]

/** The pairs in PAIRS that fall short. */
function failing(vars: Record<string, string>, mode: 'light' | 'dark'): string[] {
  const card = colourOf(vars, 'card')
  // The window is see-through; at worst it shows white behind light mode and black behind dark.
  const page = over(colourOf(vars, 'background'), mode === 'light' ? [255, 255, 255, 1] : [0, 0, 0, 1])
  const solid = (name: string, under: Rgba): Rgba => (name === 'background' ? page : over(colourOf(vars, name), under))
  return PAIRS.flatMap(([text, on, min]) => {
    const under = solid(on, card)
    const ratio = contrast(solid(text, under), under)
    return ratio < min ? [`${text}/${on}`] : []
  })
}

describe('themes', () => {
  const styles = readFileSync(join(dir, 'styles.css'), 'utf8')

  for (const { id } of THEMES) {
    it(`${id} has its file imported in styles.css`, () => {
      expect(styles).toContain(`@import './themes/${id}.css';`)
    })

    for (const mode of ['light', 'dark'] as const) {
      it(`${id} passes WCAG AA in ${mode} mode`, () => {
        expect(failing(themeVariables(id)[mode], mode)).toEqual([])
      })
    }
  }
})

describe('your own themes', () => {
  const tints = ['none', TINTS.warm, TINTS.cool, '#000000', '#ffffff', '#ff0000', '#00c000', '#8000ff']
  const accents = ['theme', 'mac', '#ff00ff', '#ffff00', '#003366'] as const
  const links = ['theme', '#ffff00', '#000080']

  for (const { id } of THEMES) {
    for (const mode of ['light', 'dark'] as const) {
      it(`pass WCAG AA on ${id} in ${mode} mode, whatever their tint, accent and links`, () => {
        const base = themeVariables(id)[mode]
        const read = (name: string): string => valueOf(base, name.slice(2))
        const failures = tints.flatMap((tint) =>
          accents.flatMap((accent) =>
            links.flatMap((link) => {
              const look = { base: id, accent, tint, link }
              const set = lookVariables(look, read, mode === 'dark', '#007aff')
              const vars = { ...base, ...Object.fromEntries(Object.entries(set).map(([k, v]) => [k.slice(2), v])) }
              return failing(vars, mode).map((pair) => `${tint} ${accent} ${link}: ${pair}`)
            }),
          ),
        )
        expect(failures).toEqual([])
      })

      it(`tint ${id} in ${mode} mode`, () => {
        const base = themeVariables(id)[mode]
        const set = lookVariables(
          { base: id, accent: 'theme', tint: TINTS.warm, link: 'theme' },
          (name) => valueOf(base, name.slice(2)),
          mode === 'dark',
          null,
        )
        expect(set['--card']).not.toBe(valueOf(base, 'card'))
        expect(set['--background']).toMatch(/^rgb\(\d+ \d+ \d+ \/ 0\.9\d\)$/)
      })
    }
  }
})
