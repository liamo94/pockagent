import { describe, expect, it } from 'vitest'
import { checkLink, linkKind } from './links'

const warning = (href: string, text: string) => checkLink(href, text).warning

describe('linkKind', () => {
  it('sorts links by what opening them does', () => {
    expect(linkKind('https://example.com')).toBe('web')
    expect(linkKind('http://example.com')).toBe('web')
    expect(linkKind('mailto:sam@example.com')).toBe('mail')
    expect(linkKind('file:///Users/sam/notes.txt')).toBe('file')
    expect(linkKind('vscode://file/Users/sam/a.ts')).toBe('app')
    expect(linkKind('javascript:alert(1)')).toBe('blocked')
    expect(linkKind('data:text/html,hi')).toBe('blocked')
    expect(linkKind('not a link')).toBe('blocked')
  })
})

describe('checkLink', () => {
  it('shows the address, and where it goes', () => {
    expect(checkLink('https://Example.com/a?b=1', 'the docs')).toEqual({
      kind: 'web',
      address: 'https://example.com/a?b=1',
      destination: 'example.com',
      warning: null,
    })
    expect(checkLink('mailto:sam@example.com', 'Sam').destination).toBe('sam@example.com')
    expect(checkLink('vscode://file/a.ts', 'open it').destination).toBe('vscode')
    expect(checkLink('file:///tmp/my%20notes.md', 'notes').destination).toBe('/tmp/my notes.md')
  })

  it('warns when the text names another site', () => {
    expect(warning('https://paypa1-login.net/x', 'paypal.com')).toBe('It says paypal.com but goes to paypa1-login.net.')
    expect(warning('https://paypal.com.evil.net', 'https://paypal.com')).toBe(
      'It says paypal.com but goes to paypal.com.evil.net.',
    )
    expect(warning('https://evil.example', 'www.github.com/sam')).toBe(
      'It says www.github.com but goes to evil.example.',
    )
  })

  it("doesn't warn when the text is the same site, or isn't an address", () => {
    expect(warning('https://www.example.com/docs', 'example.com')).toBeNull()
    expect(warning('https://docs.example.com/a', 'example.com/a')).toBeNull()
    expect(warning('https://example.com', 'docs.example.com')).toBeNull()
    expect(warning('https://github.com/sam/repo/blob/main/README.md', 'README.md')).toBeNull()
    expect(warning('https://nodejs.org', 'Node.js')).toBeNull()
    expect(warning('https://evil.example', 'the docs')).toBeNull()
  })

  it('warns about a user name before an @', () => {
    expect(warning('https://google.com@evil.example/login', 'Google')).toBe(
      'It goes to evil.example: “google.com@” before it is only a user name.',
    )
  })

  it('warns about look-alike letters, shown as browsers show them', () => {
    const check = checkLink('https://аpple.com/id', 'Apple ID')
    expect(check.destination).toBe('xn--pple-43d.com')
    expect(check.warning).toContain('xn--pple-43d.com')
    // As it comes out of Markdown.
    expect(warning('https://%D0%B0pple.com/id', 'Apple ID')).toContain('xn--pple-43d.com')
    expect(warning('https://пример.рф', 'пример')).toBeNull()
    expect(warning('https://münchen.de', 'München')).toBeNull()
  })

  it('warns when a mail link writes to someone other than the text says', () => {
    expect(warning('mailto:attacker@evil.example', 'help@bank.com')).toBe(
      'It says help@bank.com but writes to attacker@evil.example.',
    )
    expect(warning('mailto:help@bank.com', 'Help@bank.com')).toBeNull()
    expect(warning('mailto:help@bank.com', 'Email us')).toBeNull()
  })

  it("doesn't throw on a % that isn't an escape", () => {
    // Markdown leaves `%zz` as it is, and decodeURIComponent throws on it, which blanked the window.
    expect(checkLink('mailto:help%zz@bank.com', 'help@bank.com').destination).toBe('help%zz@bank.com')
    expect(checkLink('file:///tmp/100%zz.txt', 'notes').destination).toBe('/tmp/100%zz.txt')
    expect(warning('https://a%zz@evil.example', 'Google')).toContain('a%zz@')
  })

  it('gives nothing to open for blocked links', () => {
    expect(checkLink('javascript:alert(1)', 'click').kind).toBe('blocked')
  })
})
