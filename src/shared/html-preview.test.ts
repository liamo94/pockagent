import { describe, expect, it } from 'vitest'
import {
  isPreviewHeight,
  previewDocument,
  previewFirst,
  previewKey,
  previewKind,
  previewPolicy,
  webKey,
} from './html-preview'

describe('previewKind', () => {
  it('previews HTML and SVG blocks', () => {
    expect(previewKind('html', '<p>hi</p>')).toBe('html')
    expect(previewKind('HTML', '<p>hi</p>')).toBe('html')
    expect(previewKind('svg', '<svg></svg>')).toBe('svg')
    expect(previewKind('xml', '<?xml version="1.0"?>\n<svg viewBox="0 0 1 1"></svg>')).toBe('svg')
  })

  it('leaves other code alone', () => {
    expect(previewKind('xml', '<note><to>Tove</to></note>')).toBeNull()
    expect(previewKind('jsx', '<div />')).toBeNull()
    expect(previewKind(undefined, '<html></html>')).toBeNull()
  })
})

describe('previewFirst', () => {
  it('shows SVG and whole pages as previews, fragments as code', () => {
    expect(previewFirst('svg', '<svg></svg>')).toBe(true)
    expect(previewFirst('html', '<!DOCTYPE html>\n<html><body>Hi</body></html>')).toBe(true)
    expect(previewFirst('html', '<body>\n<h1>Hi</h1>\n</body>')).toBe(true)
    expect(previewFirst('html', '<button class="primary">Save</button>')).toBe(false)
    expect(previewFirst('html', '<div class="html-thing">x</div>')).toBe(false)
  })
})

describe('previewKey and webKey', () => {
  it('are per message and per block, and differ from each other', () => {
    expect(previewKey('m1', '<p>a</p>')).toBe(previewKey('m1', '<p>a</p>'))
    expect(previewKey('m1', '<p>a</p>')).not.toBe(previewKey('m1', '<p>b</p>'))
    expect(previewKey('m1', '<p>a</p>')).not.toBe(webKey('m1', '<p>a</p>'))
  })
})

describe('previewPolicy', () => {
  it('keeps a preview off the network unless allowed', () => {
    const offline = previewPolicy(false)
    expect(offline).toContain("default-src 'none'")
    expect(offline).toContain("script-src 'unsafe-inline'")
    expect(offline).not.toMatch(/https?:|\*/)
    expect(previewPolicy(true)).toContain('default-src *')
  })

  it('never lets a form send anything', () => {
    for (const web of [false, true]) expect(previewPolicy(web)).toContain("form-action 'none'")
  })
})

describe('previewDocument', () => {
  it('serves HTML as written, with a script that reports its height and keeps links on the page', () => {
    const page = previewDocument('html', '<!DOCTYPE html>\n<h1>Hi</h1>')
    expect(page.startsWith('<!DOCTYPE html>\n<h1>Hi</h1>')).toBe(true)
    expect(page).toContain("type: 'pockagent-preview-height'")
    expect(page).toContain("closest('a[href]')")
  })

  it('gives a fragment a doctype, so it renders in standards mode', () => {
    expect(previewDocument('html', '<button>Save</button>')).toMatch(/^<!doctype html>\n<button>Save<\/button>/)
  })

  it('puts an SVG on a page of its own, without its XML declaration', () => {
    const page = previewDocument('svg', '<?xml version="1.0"?>\n<svg viewBox="0 0 1 1"></svg>')
    expect(page).toMatch(/^<!doctype html>/)
    expect(page).toContain('<svg viewBox="0 0 1 1"></svg>')
    expect(page).not.toContain('<?xml')
    expect(page).toContain('pockagent-preview-height')
  })
})

describe('isPreviewHeight', () => {
  it('accepts only a height message', () => {
    expect(isPreviewHeight({ type: 'pockagent-preview-height', height: 120 })).toBe(true)
    expect(isPreviewHeight({ type: 'pockagent-preview-height', height: Number.NaN })).toBe(false)
    expect(isPreviewHeight({ type: 'other', height: 120 })).toBe(false)
    expect(isPreviewHeight('pockagent-preview-height')).toBe(false)
    expect(isPreviewHeight(null)).toBe(false)
  })
})
