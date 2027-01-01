import { describe, expect, it } from 'vitest'
import { commandTerminal, shellLine, shellQuote, shellWord, yourTerminal, yourTerminalFirst } from './terminals'

describe('your terminal', () => {
  it('is the one you picked while it’s installed', () => {
    expect(yourTerminal('iterm', ['terminal', 'iterm', 'ghostty'])).toBe('iterm')
  })

  it('is Ghostty, then iTerm, Warp and Terminal, when you haven’t picked or yours is gone', () => {
    expect(yourTerminal(null, ['terminal', 'iterm', 'ghostty'])).toBe('ghostty')
    expect(yourTerminal('warp', ['terminal', 'iterm'])).toBe('iterm')
    expect(yourTerminal(null, ['vscode', 'finder'])).toBe('terminal')
  })

  it('runs commands in the next one you have when yours is Warp', () => {
    expect(commandTerminal('warp', ['terminal', 'warp', 'ghostty'])).toBe('ghostty')
    expect(commandTerminal('warp', ['terminal', 'warp'])).toBe('terminal')
    expect(commandTerminal('iterm', ['terminal', 'iterm', 'ghostty'])).toBe('iterm')
  })

  it('comes first of the terminals in Open folder in…', () => {
    const apps = ['vscode', 'finder', 'terminal', 'iterm', 'ghostty'].map((id) => ({ id }))
    const ids = (picked: 'iterm' | 'terminal' | null) => yourTerminalFirst(apps, picked).map((a) => a.id)
    expect(ids('iterm')).toEqual(['vscode', 'finder', 'iterm', 'terminal', 'ghostty'])
    expect(ids(null)).toEqual(['vscode', 'finder', 'ghostty', 'terminal', 'iterm'])
    expect(ids('terminal')).toEqual(['vscode', 'finder', 'terminal', 'iterm', 'ghostty'])
  })
})

describe('what’s typed into a terminal', () => {
  it('keeps spaces, dollars and quotes in a path as one word', () => {
    expect(shellQuote("/Users/me/it's $HOME")).toBe(`'/Users/me/it'\\''s $HOME'`)
  })

  it('quotes a word only when a shell would split or expand it', () => {
    expect(shellWord('/opt/homebrew/bin/claude')).toBe('/opt/homebrew/bin/claude')
    expect(shellWord('/Users/me/my tools/claude')).toBe(`'/Users/me/my tools/claude'`)
    expect(shellWord('/Users/me/$bin/codex')).toBe(`'/Users/me/$bin/codex'`)
  })

  it('goes to the folder, then runs the command', () => {
    expect(shellLine('/u/my app')).toBe(`cd '/u/my app'`)
    expect(shellLine('/u/my app', '/opt/bin/claude')).toBe(`cd '/u/my app' && '/opt/bin/claude'`)
  })
})
