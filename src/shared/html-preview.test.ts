import { describe, expect, it } from 'vitest'
import {
  hasScripts,
  isPreviewHeight,
  isPreviewLink,
  previewDocument,
  previewFirst,
  previewKey,
  previewKind,
  previewPolicy,
  scriptsKey,
  webKey,
} from './html-preview'

describe('previewKind', () => {
  it('previews HTML and SVG blocks', () => {
    expect(previewKind('html', '<p>hi</p>')).toBe('html')
    expect(previewKind('HTML', '<p>hi</p>')).toBe('html')
    expect(previewKind('svg', '<svg></svg>')).toBe('svg')
    expect(previewKind('xml', '<?xml version="1.0"?>\n<svg viewBox="0 0 1 1"></svg>')).toBe('svg')
  })

  it('previews a whole SVG picture in a block that names no language', () => {
    expect(previewKind(undefined, '<svg viewBox="0 0 1 1">\n  <circle r="1" />\n</svg>\n')).toBe('svg')
    expect(previewKind(undefined, '<svg viewBox="0 0 1 1">')).toBeNull()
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

describe('hasScripts', () => {
  it('finds a script, a handler or a javascript: link', () => {
    expect(hasScripts('<p>Hi</p><script>alert(1)</script>')).toBe(true)
    expect(hasScripts('<svg><circle onclick="go()"/></svg>')).toBe(true)
    expect(hasScripts('<a href="javascript:go()">Go</a>')).toBe(true)
    expect(hasScripts('<p class="note">Hi</p><a href="https://example.com">a</a>')).toBe(false)
  })
})

describe('previewKey, webKey and scriptsKey', () => {
  it('are per message and per block, and differ from each other', () => {
    expect(previewKey('m1', '<p>a</p>')).toBe(previewKey('m1', '<p>a</p>'))
    expect(previewKey('m1', '<p>a</p>')).not.toBe(previewKey('m1', '<p>b</p>'))
    expect(previewKey('m1', '<p>a</p>')).not.toBe(webKey('m1', '<p>a</p>'))
    expect(scriptsKey('m1', '<p>a</p>')).not.toBe(webKey('m1', '<p>a</p>'))
  })
})

describe('previewPolicy', () => {
  it('keeps a preview off the network unless allowed', () => {
    const offline = previewPolicy(false, true, 'n')
    expect(offline).toContain("default-src 'none'")
    expect(offline).toContain("script-src 'unsafe-inline'")
    expect(offline).not.toMatch(/https?:|\*/)
    expect(previewPolicy(true, false, 'n')).toContain('default-src *')
  })

  it('runs only the app’s own script until you run the page’s', () => {
    for (const web of [false, true]) {
      const off = previewPolicy(web, false, 'abc')
      expect(off).toContain("script-src 'nonce-abc'")
      expect(off).not.toContain("unsafe-inline' 'unsafe-eval")
      expect(off).not.toContain('unsafe-eval')
    }
    // With a nonce, 'unsafe-inline' would be ignored, so running scripts drops it.
    expect(previewPolicy(false, true, 'abc')).not.toContain('nonce')
    expect(previewPolicy(true, true, 'abc')).toContain("script-src * 'unsafe-inline'")
  })

  it('never lets a form send anything', () => {
    for (const web of [false, true])
      for (const scripts of [false, true]) expect(previewPolicy(web, scripts, 'n')).toContain("form-action 'none'")
  })
})

describe('previewDocument', () => {
  it('serves HTML as written, with a script that reports its height and hands links to the UI', () => {
    const page = previewDocument('html', '<!DOCTYPE html>\n<h1>Hi</h1>', 'abc')
    expect(page.startsWith('<!DOCTYPE html>\n<h1>Hi</h1>')).toBe(true)
    expect(page).toContain('<script nonce="abc">')
    expect(page).toContain("type: 'pockagent-preview-height'")
    expect(page).toContain("type: 'pockagent-preview-link'")
  })

  it('gives a fragment a doctype, so it renders in standards mode', () => {
    expect(previewDocument('html', '<button>Save</button>', 'n')).toMatch(/^<!doctype html>\n<button>Save<\/button>/)
  })

  it('puts an SVG on a page of its own, without its XML declaration', () => {
    const page = previewDocument('svg', '<?xml version="1.0"?>\n<svg viewBox="0 0 1 1"></svg>', 'n')
    expect(page).toMatch(/^<!doctype html>/)
    expect(page).toContain('<svg viewBox="0 0 1 1"></svg>')
    expect(page).not.toContain('<?xml')
    expect(page).toContain('pockagent-preview-height')
  })
})

describe('isPreviewLink', () => {
  it('accepts a link to open, but not one back to a preview', () => {
    expect(isPreviewLink({ type: 'pockagent-preview-link', href: 'https://example.com/', text: 'Example' })).toBe(true)
    expect(isPreviewLink({ type: 'pockagent-preview-link', href: 'pockagent-preview://abc/next.html', text: '' })).toBe(
      false,
    )
    expect(isPreviewLink({ type: 'pockagent-preview-link', href: 'https://example.com/' })).toBe(false)
    expect(isPreviewLink({ type: 'pockagent-preview-height', height: 1 })).toBe(false)
    expect(isPreviewLink(null)).toBe(false)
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
