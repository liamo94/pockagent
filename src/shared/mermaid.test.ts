import { describe, expect, it } from 'vitest'
import {
  diagramError,
  diagramKey,
  diagramSize,
  hashText,
  isMermaid,
  mermaidThemeVariables,
  standaloneSvg,
} from './mermaid'

const SVG =
  '<svg id="d1" width="100%" xmlns="http://www.w3.org/2000/svg" style="max-width: 320.5px;" viewBox="-8 -8 320.5 140" role="graphics-document"><g></g></svg>'

describe('isMermaid', () => {
  it('knows a mermaid block by its language', () => {
    expect(isMermaid('mermaid')).toBe(true)
    expect(isMermaid('Mermaid')).toBe(true)
    expect(isMermaid('ts')).toBe(false)
    expect(isMermaid(undefined)).toBe(false)
  })
})

describe('diagramKey', () => {
  it('is the same for the same diagram in a message, and differs otherwise', () => {
    expect(diagramKey('m1', 'graph TD; A-->B')).toBe(diagramKey('m1', 'graph TD; A-->B'))
    expect(diagramKey('m1', 'graph TD; A-->B')).not.toBe(diagramKey('m1', 'graph TD; A-->C'))
    expect(diagramKey('m1', 'graph TD; A-->B')).not.toBe(diagramKey('m2', 'graph TD; A-->B'))
    expect(diagramKey('m1', 'x').startsWith('m1#')).toBe(true)
  })

  it('hashes text to a short name', () => {
    expect(hashText('')).toBe(hashText(''))
    expect(hashText('a'.repeat(10_000)).length).toBeLessThanOrEqual(7)
  })
})

describe('diagramError', () => {
  it('keeps the first line of Mermaid’s message', () => {
    expect(diagramError("Parse error on line 3:\n  A -->\n------^\nExpecting 'AMP', got 'EOF'")).toBe(
      'Parse error on line 3',
    )
    expect(diagramError('')).toBe('Mermaid couldn’t read it')
  })
})

describe('diagramSize', () => {
  it('reads the size from the viewBox', () => {
    expect(diagramSize(SVG)).toEqual({ width: 320.5, height: 140 })
    expect(diagramSize('<svg viewBox="0,0,10,20"></svg>')).toEqual({ width: 10, height: 20 })
    expect(diagramSize('<svg></svg>')).toBeNull()
    expect(diagramSize('<svg viewBox="0 0 0 0"></svg>')).toBeNull()
  })
})

describe('standaloneSvg', () => {
  it('gives the diagram its own size, instead of filling its container', () => {
    const file = standaloneSvg(SVG)
    expect(file.startsWith('<?xml')).toBe(true)
    expect(file).toContain('<svg width="320.5" height="140" id="d1" xmlns=')
    expect(file).not.toContain('100%')
    expect(file).not.toContain('max-width')
    expect(file).toContain('viewBox="-8 -8 320.5 140"')
  })

  it('leaves an SVG without a viewBox as it is', () => {
    expect(standaloneSvg('<svg></svg>')).toBe('<svg></svg>')
  })
})

describe('mermaidThemeVariables', () => {
  it('draws in the app’s colours', () => {
    const colors = {
      background: 'rgb(250, 250, 250)',
      foreground: 'rgb(29, 33, 33)',
      card: 'rgb(255, 255, 255)',
      muted: 'rgb(238, 240, 239)',
      mutedForeground: 'rgb(107, 115, 114)',
      accent: 'rgb(230, 247, 241)',
      accentForeground: 'rgb(15, 61, 47)',
      primary: 'rgb(51, 199, 153)',
      secondary: 'rgb(238, 240, 239)',
      border: 'rgba(0, 0, 0, 0.09)',
      destructive: 'rgb(217, 68, 66)',
      fontFamily: '-apple-system, sans-serif',
    }
    const theme = mermaidThemeVariables(colors, true)
    expect(theme).toMatchObject({
      darkMode: true,
      background: colors.card,
      primaryColor: colors.accent,
      primaryBorderColor: colors.primary,
      lineColor: colors.mutedForeground,
      fontFamily: colors.fontFamily,
    })
  })
})
