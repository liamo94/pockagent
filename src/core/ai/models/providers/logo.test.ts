import { describe, expect, it } from 'vitest'
import { providers } from '.'
import { brandMark } from './logo'

describe('brand marks', () => {
  it('draws one shape in the brand’s colours, for light and dark backgrounds', () => {
    const mark = brandMark('M0 0h24v24H0z', { light: '#000000', dark: '#FFFFFF' })
    expect(mark).toEqual({
      viewBox: '0 0 24 24',
      light: '<path d="M0 0h24v24H0z" fill="#000000" fill-rule="evenodd"/>',
      dark: '<path d="M0 0h24v24H0z" fill="#FFFFFF" fill-rule="evenodd"/>',
    })
  })

  it('leaves out the dark version when the brand has one colour for both', () => {
    expect(brandMark('M0 0z', { light: '#D97757' }, { evenOdd: false })).toEqual({
      viewBox: '0 0 24 24',
      light: '<path d="M0 0z" fill="#D97757"/>',
    })
  })
})

describe('every provider’s logo', () => {
  const all = providers({ helper: '/nowhere' })

  it('is a brand’s mark in its own colours, or one of our icons in the text colour', () => {
    for (const { id, logo } of all) {
      if (logo.brand) {
        // Brands don't let their marks be recoloured (13.8), so nothing follows the text colour.
        for (const svg of [logo.brand.light, logo.brand.dark ?? '']) expect(svg, id).not.toContain('currentColor')
      } else expect(logo.d, id).toBeTruthy()
    }
    // Apple doesn't let other apps use its logo: a chip of ours.
    expect(all.find((p) => p.id === 'apple')?.logo.brand).toBeUndefined()
  })

  it('is only shapes and gradients: no script, event handler or outside link', () => {
    // ProviderLogo.tsx puts this markup into the page as it is (Review 2 of Phase 13).
    const allowed = new Set([
      'path',
      'g',
      'rect',
      'circle',
      'ellipse',
      'defs',
      'linearGradient',
      'radialGradient',
      'stop',
    ])
    for (const { id, logo } of all) {
      for (const svg of [logo.brand?.light ?? '', logo.brand?.dark ?? '']) {
        for (const [, tag] of svg.matchAll(/<([a-zA-Z]+)/g)) expect(allowed, `${id}: <${tag}>`).toContain(tag)
        expect(svg, id).not.toMatch(/\son[a-z]+=|href|javascript:/i)
      }
    }
  })

  it('names its gradients by the drawing’s id, so two drawings never share one', () => {
    for (const { id, logo } of all) {
      for (const svg of [logo.brand?.light ?? '', logo.brand?.dark ?? '']) {
        for (const [, name] of svg.matchAll(/id="([^"]+)"/g)) expect(name, id).toMatch(/^\{id\}-/)
        for (const [, ref] of svg.matchAll(/url\(#([^)]+)\)/g)) expect(svg, id).toContain(`id="${ref}"`)
      }
    }
  })
})
