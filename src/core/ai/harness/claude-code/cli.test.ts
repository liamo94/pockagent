import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { claudeEnv, editsGo, signInUrl } from './cli'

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

describe('editsGo (Liam’s list)', () => {
  const base = mkdtempSync(join(tmpdir(), 'pockagent-modes-'))
  const config = join(base, 'config')
  const folder = join(base, 'app')
  const managed = join(base, 'managed-settings.json')
  mkdirSync(config)
  mkdirSync(join(folder, '.claude'), { recursive: true })
  const mode = (file: string, defaultMode: string | null): void =>
    writeFileSync(file, JSON.stringify(defaultMode ? { permissions: { defaultMode } } : {}))
  const goes = (trusted: boolean, edits?: 'ask' | 'allow'): boolean =>
    editsGo(config, { folder, ...(edits && { edits }) }, trusted, managed)

  it('asks with no settings, and goes as Claude Code’s own default mode says', () => {
    expect(goes(true)).toBe(false)
    mode(join(config, 'settings.json'), 'acceptEdits')
    expect(goes(false)).toBe(true)
    mode(join(config, 'settings.json'), 'bypassPermissions')
    expect(goes(false)).toBe(true)
    mode(join(config, 'settings.json'), 'plan')
    expect(goes(false)).toBe(false)
  })

  it('reads the folder’s settings over yours only once it’s trusted, and an organisation’s over both', () => {
    mode(join(config, 'settings.json'), 'acceptEdits')
    mode(join(folder, '.claude', 'settings.json'), 'default')
    expect(goes(false)).toBe(true)
    expect(goes(true)).toBe(false)
    mode(join(folder, '.claude', 'settings.local.json'), 'acceptEdits')
    expect(goes(true)).toBe(true)
    mode(managed, 'default')
    expect(goes(true)).toBe(false)
  })

  it('does as Settings says when it isn’t left to Claude Code', () => {
    mode(managed, 'acceptEdits')
    expect(goes(true, 'ask')).toBe(false)
    mode(managed, 'default')
    expect(goes(true, 'allow')).toBe(true)
  })
})
