import { afterEach, describe, expect, it, vi } from 'vitest'
import { claudeEnv, signInUrl } from './cli'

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

describe('claudeEnv', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('leaves out an API key and the Claude Code session pockagent was started from', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-key')
    vi.stubEnv('CLAUDECODE', '1')
    vi.stubEnv('CLAUDE_CODE_ENTRYPOINT', 'cli')
    vi.stubEnv('CLAUDE_CODE_SESSION_ID', 'abc')
    vi.stubEnv('CLAUDE_CODE_MESSAGING_SOCKET', '/tmp/socket')
    vi.stubEnv('CLAUDE_EFFORT', 'low')
    vi.stubEnv('CLAUDE_CODE_MAX_OUTPUT_TOKENS', '1000')
    const env = claudeEnv('/opt/homebrew/bin/claude', '/Users/me/.claude-work')
    for (const name of [
      'ANTHROPIC_API_KEY',
      'CLAUDECODE',
      'CLAUDE_CODE_ENTRYPOINT',
      'CLAUDE_CODE_SESSION_ID',
      'CLAUDE_CODE_MESSAGING_SOCKET',
      'CLAUDE_EFFORT',
    ]) {
      expect(env[name], name).toBeUndefined()
    }
    // Your own settings for it stay.
    expect(env.CLAUDE_CODE_MAX_OUTPUT_TOKENS).toBe('1000')
    expect(env.CLAUDE_CONFIG_DIR).toBe('/Users/me/.claude-work')
    expect(env.PATH?.split(':')[0]).toBe('/opt/homebrew/bin')
  })
})
