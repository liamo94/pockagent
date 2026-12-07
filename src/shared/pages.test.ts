import { describe, expect, it } from 'vitest'
import { isWebUrl, typedUrl } from './pages'

describe('isWebUrl', () => {
  it('takes http and https links only', () => {
    expect(isWebUrl('https://example.com/post')).toBe(true)
    expect(isWebUrl('http://localhost:8000')).toBe(true)
    expect(isWebUrl('ftp://example.com')).toBe(false)
    expect(isWebUrl('example.com')).toBe(false)
    expect(isWebUrl('https://example.com and more')).toBe(false)
  })
})

describe('typedUrl', () => {
  it('keeps a web link as it is, without the spaces round it', () => {
    expect(typedUrl('  https://example.com/post?q=1 ')).toBe('https://example.com/post?q=1')
  })

  it('adds https:// to a link written without it', () => {
    expect(typedUrl('example.com')).toBe('https://example.com')
    expect(typedUrl('www.example.co.uk/a/b#c')).toBe('https://www.example.co.uk/a/b#c')
    expect(typedUrl('example.com:8080/path')).toBe('https://example.com:8080/path')
    expect(typedUrl('bücher.de/angebote')).toBe('https://bücher.de/angebote')
  })

  it('refuses what isn’t a link', () => {
    expect(typedUrl('')).toBeNull()
    expect(typedUrl('hello')).toBeNull()
    expect(typedUrl('two words.com')).toBeNull()
    expect(typedUrl('mailto:me@example.com')).toBeNull()
    expect(typedUrl('file:///etc/passwd')).toBeNull()
    expect(typedUrl('localhost')).toBeNull()
  })
})
