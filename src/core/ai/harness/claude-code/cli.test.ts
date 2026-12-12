import { describe, expect, it } from 'vitest'
import { signInUrl } from './cli'

describe('signInUrl', () => {
  it('finds the sign-in page in what `claude auth login` prints', () => {
    const url = 'https://claude.ai/oauth/authorize?code=true&state=abc'
    expect(signInUrl('Opening browser to sign in…\n')).toBeNull()
    expect(signInUrl(`Opening browser to sign in…\nIf the browser didn't open, visit: ${url}\nPaste code`)).toBe(url)
  })

  it('takes the page out of a terminal link', () => {
    const url = 'https://claude.ai/oauth/authorize?state=abc'
    const link = `\x1b]8;;${url}\x07${url}\x1b]8;;\x07`
    expect(signInUrl(`If the browser didn't open, visit: ${link}\n`)).toBe(url)
  })
})
