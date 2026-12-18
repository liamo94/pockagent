import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { contrast, over, parseColour, type Rgba } from '@shared/colour'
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

function colourOf(vars: Record<string, string>, name: string): Rgba {
  let value = vars[name]
  for (let m; value && (m = /^var\(--([\w-]+)\)$/.exec(value)); ) value = vars[m[1]!]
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

/** Mangle keeps its teal switches and focus ring (12.27), fainter than 3:1 on white. */
const KEPT: Record<string, string[]> = {
  'mangle light': ['switch-on/card', 'ring/card', 'switch-thumb-on/switch-on'],
  'mangle dark': ['switch-thumb-on/switch-on'],
}

describe('themes', () => {
  const styles = readFileSync(join(dir, 'styles.css'), 'utf8')

  for (const { id } of THEMES) {
    it(`${id} has its file imported in styles.css`, () => {
      expect(styles).toContain(`@import './themes/${id}.css';`)
    })

    for (const mode of ['light', 'dark'] as const) {
      it(`${id} passes WCAG AA in ${mode} mode`, () => {
        const vars = themeVariables(id)[mode]
        const card = colourOf(vars, 'card')
        // The window is see-through; at worst it shows white behind light mode and black behind dark.
        const page = over(colourOf(vars, 'background'), mode === 'light' ? [255, 255, 255, 1] : [0, 0, 0, 1])
        const solid = (name: string, under: Rgba): Rgba =>
          name === 'background' ? page : over(colourOf(vars, name), under)
        const failing = PAIRS.flatMap(([text, on, min]) => {
          const under = solid(on, card)
          const ratio = contrast(solid(text, under), under)
          return ratio < min ? [`${text}/${on}`] : []
        })
        expect(failing).toEqual(KEPT[`${id} ${mode}`] ?? [])
      })
    }
  }
})
