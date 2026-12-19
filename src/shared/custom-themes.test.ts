import { describe, expect, it } from 'vitest'
import { freeThemeName, lookOf, lookVariables, themeColour, themeName, type CustomTheme } from './custom-themes'
import { parseSettings } from './settings'

const mine: CustomTheme = {
  id: 'own-1',
  name: 'Work',
  base: 'eqipd',
  accent: '#ff00ff',
  tint: '#f0a040',
  link: 'theme',
}

describe('your own themes', () => {
  it('are saved in settings, and one that can’t be read loses only itself', () => {
    const settings = parseSettings({
      theme: 'own-1',
      customThemes: [mine, { id: 'own-2', name: '', base: 'eqipd' }, { ...mine, id: 'own-3', base: 'mangle' }],
    })
    expect(settings.customThemes).toEqual([mine])
    expect(settings.theme).toBe('own-1')
  })

  it('fall back to pockagent once the chosen one is gone', () => {
    expect(parseSettings({ theme: 'own-9', customThemes: [mine] }).theme).toBe('pockagent')
    expect(parseSettings({ theme: 'mangle' }).theme).toBe('pockagent')
    expect(parseSettings({ theme: 'drawzilla' }).theme).toBe('drawzilla')
  })

  it('bring their own accent; a built-in theme takes Accent colour', () => {
    expect(lookOf('own-1', 'mac', [mine])).toEqual({ base: 'eqipd', accent: '#ff00ff', tint: '#f0a040', link: 'theme' })
    expect(lookOf('channelloop', 'mac', [mine])).toEqual({
      base: 'channelloop',
      accent: 'mac',
      tint: 'none',
      link: 'theme',
    })
  })

  it('are named and coloured as you made them', () => {
    expect(themeName('own-1', [mine])).toBe('Work')
    expect(themeName('channelloop', [mine])).toBe('ChannelLoop')
    expect(themeColour(lookOf('own-1', 'theme', [mine]), null)).toBe('#ff00ff')
    expect(themeColour(lookOf('eqipd', 'mac', []), '#007aff')).toBe('#007aff')
    expect(themeColour(lookOf('eqipd', 'theme', []), null)).toBe('#85dcb0')
  })

  it('start as “My theme”, numbered once that’s taken', () => {
    expect(freeThemeName([])).toBe('My theme')
    expect(freeThemeName([{ ...mine, name: 'My theme' }])).toBe('My theme 2')
    expect(
      freeThemeName([
        { ...mine, name: 'My theme' },
        { ...mine, name: 'My theme 2' },
      ]),
    ).toBe('My theme 3')
    const long = 'x'.repeat(40)
    expect(freeThemeName([{ ...mine, name: long }], long)).toBe(`${'x'.repeat(38)} 2`)
    expect(freeThemeName([], 'Work copy')).toBe('Work copy')
  })

  it('on a tint, work out the theme’s own colour again until the Mac’s accent arrives', () => {
    const read = (name: string): string =>
      ({
        '--card': '#ffffff',
        '--background': 'rgb(237 242 241 / 0.92)',
        '--foreground': '#1f2833',
        '--brand': '#0b8576',
      })[name] ?? ''
    const look = { base: 'eqipd' as const, accent: 'mac' as const, tint: '#f0a040', link: 'theme' }
    expect(lookVariables(look, read, false, null)['--brand']).toBe('#0b8576')
    expect(lookVariables({ ...look, tint: 'none' }, read, false, null)).toEqual({})
  })
})
