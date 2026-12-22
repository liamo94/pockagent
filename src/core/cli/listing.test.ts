import { describe, expect, it } from 'vitest'
import { pathLine, profileFor, PROFILE_MARK, withPathLine } from './path'
import { completionLines, foundText, PLAIN, shortWhen, TERMINAL } from './listing'
import { zshCompletion } from './completion'
import { chatCommand } from './args'

const now = new Date(2026, 11, 22, 15, 0).getTime()

describe('what the command line lists (CLI review)', () => {
  it('says when a chat was used, as short as it can', () => {
    expect(shortWhen(new Date(2026, 11, 22, 9, 5).getTime(), now)).toBe('09:05')
    expect(shortWhen(new Date(2026, 11, 20).getTime(), now)).toBe('20 Dec')
    expect(shortWhen(new Date(2025, 2, 3).getTime(), now)).toBe('3 Mar 2025')
  })

  it('lists found chats with what matched, in bold only in a terminal, and each one’s ID', () => {
    const found = [
      {
        type: 'found' as const,
        id: 'c1',
        title: 'Tax',
        snippet: 'the [[deadline]]\n\n is soon',
        lastActiveAt: new Date(2026, 11, 20).getTime(),
        done: true,
      },
      { type: 'found' as const, id: 'c2', title: 'Lunch', snippet: null, lastActiveAt: now, done: false },
    ]
    expect(foundText(found, now, PLAIN)).toBe(
      'Tax · 20 Dec · Done\n  the deadline is soon\n  c1\n\nLunch · 15:00\n  c2',
    )
    expect(foundText(found.slice(0, 1), now, TERMINAL)).toContain('the \x1b[1mdeadline\x1b[22m is soon')
  })

  it('lists models and prompts as zsh completes them, colons escaped', () => {
    expect(
      completionLines([
        { type: 'model', id: 'ollama/llama3:8b', name: 'Llama 3', isDefault: true },
        { type: 'saved-prompt', name: 'Triage', shaped: true },
        { type: 'done', usage: null },
      ]),
    ).toBe('ollama/llama3\\:8b:Llama 3 (default)\nTriage:answers as JSON')
  })

  it('completes under the command’s own name, asking it for models and prompts', () => {
    const script = zshCompletion('pockagent-dev')
    expect(script).toContain('compdef _pockagent_dev pockagent-dev')
    expect(script).toContain('$(pockagent-dev models --complete 2>/dev/null)')
    expect(script).toContain('$(pockagent-dev prompts --complete 2>/dev/null)')
  })

  it('reads chat’s slash commands, and anything else as a message', () => {
    expect(chatCommand(' /EXIT ')).toBe('exit')
    expect(chatCommand('/new')).toBe('new')
    expect(chatCommand('/open')).toBe('open')
    expect(chatCommand('/?')).toBe('help')
    expect(chatCommand('/etc/hosts is odd')).toBeNull()
  })
})

describe('Add to PATH (CLI review)', () => {
  it('writes to the profile a login shell reads, for zsh and bash', () => {
    expect(profileFor('/bin/zsh', '/Users/me')).toBe('/Users/me/.zprofile')
    expect(profileFor('/opt/homebrew/bin/bash', '/Users/me')).toBe('/Users/me/.bash_profile')
    expect(profileFor('/usr/local/bin/fish', '/Users/me')).toBeNull()
  })

  it('writes the folder with $HOME, as you’d type it', () => {
    expect(pathLine('/Users/me/.local/bin', '/Users/me')).toBe('export PATH="$HOME/.local/bin:$PATH"')
    expect(pathLine('/opt/tools', '/Users/me')).toBe('export PATH="/opt/tools:$PATH"')
  })

  it('adds its line once, after what’s there', () => {
    const line = 'export PATH="$HOME/.local/bin:$PATH"'
    expect(withPathLine('', line)).toBe(`${PROFILE_MARK}\n${line}\n`)
    const added = withPathLine('eval "$(brew shellenv)"', line)!
    expect(added).toBe(`eval "$(brew shellenv)"\n\n${PROFILE_MARK}\n${line}\n`)
    expect(withPathLine(added, line)).toBeNull()
  })
})
