import { describe, expect, it } from 'vitest'
import { accentVariables, type AccentSurfaces } from './accent'
import { contrast, over, parseColour, type Rgba } from './colour'

const LIGHT: AccentSurfaces = {
  card: '#ffffff',
  background: 'rgb(250 250 250 / 0.92)',
  foreground: '#18181b',
  dark: false,
  fills: true,
}
const DARK: AccentSurfaces = {
  card: '#161618',
  background: 'rgb(12 12 13 / 0.94)',
  foreground: '#ededef',
  dark: true,
  fills: true,
}
const c = (text: string): Rgba => parseColour(text)!

/** A spread of colours: greys, the Mac's accents, and the brightest and darkest of each hue. */
const COLOURS = [
  '#000000',
  '#ffffff',
  '#808080',
  '#007aff',
  '#a550a7',
  '#f74f9e',
  '#ff5257',
  '#f7821b',
  '#ffc600',
  '#62ba46',
  '#8c8c8c',
  '#ffff00',
  '#00ffff',
  '#00ff00',
  '#0000ff',
  '#ff00ff',
  '#330000',
  '#f6c73b',
]

describe('accentVariables', () => {
  for (const surfaces of [LIGHT, DARK]) {
    const mode = surfaces.dark ? 'dark' : 'light'
    const card = c(surfaces.card)
    const page = over(c(surfaces.background), surfaces.dark ? [0, 0, 0, 1] : [255, 255, 255, 1])
    for (const colour of COLOURS) {
      it(`keeps ${colour} readable in ${mode} mode`, () => {
        const vars = accentVariables(colour, surfaces)!
        expect(vars['--brand']).toBe(colour)
        expect(contrast(c(vars['--on-brand']!), c(colour))).toBeGreaterThanOrEqual(3)
        expect(contrast(c(vars['--primary-foreground']!), c(vars['--primary']!))).toBeGreaterThanOrEqual(4.5)
        expect(contrast(c(vars['--brand-text']!), card)).toBeGreaterThanOrEqual(4.5)
        expect(contrast(c(vars['--brand-text']!), page)).toBeGreaterThanOrEqual(4.5)
        expect(contrast(c(vars['--switch-thumb-on']!), c(vars['--switch-on']!))).toBeGreaterThanOrEqual(3)
        expect(contrast(c(surfaces.foreground), c(vars['--accent']!))).toBeGreaterThanOrEqual(4.5)
        expect(contrast(c(surfaces.foreground), c(vars['--user-bubble']!))).toBeGreaterThanOrEqual(4.5)
      })
    }
  }

  it("leaves pockagent's black buttons and grey selection alone", () => {
    expect(Object.keys(accentVariables('#007aff', { ...LIGHT, fills: false })!)).toEqual([
      '--brand',
      '--on-brand',
      '--brand-text',
      '--ring',
    ])
  })

  it('keeps a colour that already reads as it is', () => {
    expect(accentVariables('#1d4ed8', LIGHT)!['--brand-text']).toBe('#1d4ed8')
  })

  it('reads the minified colours the built app reads back', () => {
    const minified = accentVariables('#a550a7', { ...LIGHT, card: '#fff', background: '#fafafaeb' })
    expect(minified).toEqual(accentVariables('#a550a7', LIGHT))
  })

  it("reads nothing it can't parse", () => {
    expect(accentVariables('blue', LIGHT)).toBeNull()
    expect(accentVariables('rgb(0 0 0 / 0.5)', LIGHT)).toBeNull()
  })
})
