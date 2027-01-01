import { describe, expect, it } from 'vitest'
import { handoffApp, handoffFallback, handoffName, handoffPrompt, handoffUrl } from './handoff'

describe('Continue on…', () => {
  it('writes the handoff: a summary and your last message, the whole chat, or a file to read', () => {
    expect(handoffPrompt({ title: 'Parser', summary: 'They fixed the lexer.', lastMessage: 'Now the parser?' })).toBe(
      [
        "I'm continuing a chat from pockagent, “Parser”. Here's where it got to:",
        'They fixed the lexer.',
        'My last message there was:',
        'Now the parser?',
      ].join('\n\n'),
    )
    expect(handoffPrompt({ title: 'Parser', whole: '# Parser\n' })).toContain(
      'in full, so you can pick up from my last message:\n\n# Parser',
    )
    expect(handoffPrompt({ title: 'Parser', file: '/tmp/h.md' })).toContain('Read the whole conversation in /tmp/h.md')
  })

  it('links each app with the prompt, and its folder where it takes one', () => {
    expect(handoffUrl('claude-code', 'Go on', '/u/dev/x')).toBe('claude://code/new?q=Go%20on&folder=%2Fu%2Fdev%2Fx')
    expect(handoffUrl('codex', 'Go on', '/u/x')).toBe('codex://new?prompt=Go%20on&path=%2Fu%2Fx')
    expect(handoffUrl('codex', 'Go on', null)).toBe('codex://new?prompt=Go%20on')
    expect(handoffUrl('claude-ai', 'Go on', null)).toBe('https://claude.ai/new?q=Go%20on')
    expect(handoffUrl('claude-ai', 'Go on', null, true)).toBe('claude://claude.ai/new?q=Go%20on')
    expect(handoffUrl('chatgpt', 'Go on', '/u/x')).toBe('https://chatgpt.com/?q=Go%20on')
    expect(handoffUrl('t3-code', 'Go on', null)).toBeNull()
  })

  it('has no link for a prompt too long for one, so it’s copied and the app opens empty', () => {
    const long = 'x'.repeat(9_000)
    expect(handoffUrl('chatgpt', long, null)).toBeNull()
    expect(handoffUrl('claude-ai', long, null, true)).not.toBeNull()
    expect(handoffUrl('claude-code', 'x'.repeat(30_001), null)).toBeNull()
    expect(handoffUrl('claude-code', '/compact', null)).toBeNull()
    expect(handoffFallback('claude-code', '/u/x')).toBe('claude://code/new?folder=%2Fu%2Fx')
    expect(handoffFallback('t3-code', null)).toBe('t3code://app')
    expect(handoffFallback('terminal-claude', null)).toBeNull()
  })

  it('names claude and codex by your terminal, and knows them by their old Ghostty IDs', () => {
    expect(handoffName(handoffApp('terminal-claude')!, 'iterm')).toBe('claude in iTerm')
    expect(handoffName(handoffApp('ghostty-codex')!, 'ghostty')).toBe('codex in Ghostty')
    expect(handoffName(handoffApp('chatgpt')!, 'iterm')).toBe('ChatGPT')
  })
})
