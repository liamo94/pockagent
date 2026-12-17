import { describe, expect, it } from 'vitest'
import { enterLabel, modelValue, targetOf } from './palette-targets'

describe('targetOf', () => {
  it('reads the chat, model or saved prompt a ⌘K row is for', () => {
    expect(targetOf('chat:c1')).toEqual({ kind: 'chat', id: 'c1' })
    expect(targetOf('chat:c1@m7')).toEqual({ kind: 'chat', id: 'c1' })
    expect(targetOf('handoff:codex')).toEqual({ kind: 'handoff', id: 'codex' })
    expect(targetOf('ask:what next')).toEqual({ kind: 'ask', text: 'what next' })
    expect(targetOf('setting:Prompt cache')).toEqual({ kind: 'setting', label: 'Prompt cache' })
    expect(targetOf('prompt:p1')).toEqual({ kind: 'prompt', id: 'p1' })
    const routed = { providerId: 'openrouter', modelId: 'anthropic/claude-haiku-5.5:free' }
    expect(targetOf(modelValue(routed))).toEqual({ kind: 'model', model: routed })
  })

  it('has nothing for rows without actions', () => {
    expect(targetOf('command:new-chat')).toBeNull()
    expect(targetOf('chat:more')).toBeNull()
    expect(targetOf('model:no-provider')).toBeNull()
    expect(targetOf(null)).toBeNull()
  })
})

describe('enterLabel (12.19)', () => {
  it('says what ↩ does on the row', () => {
    expect(enterLabel('command:new-chat', null)).toBe('Run')
    expect(enterLabel('chat:abc', null)).toBe('Open chat')
    expect(enterLabel('chat:abc', 'link-chat')).toBe('Choose')
    expect(enterLabel('tool-group:code', 'chat-tools')).toBe('Turn on or off')
    expect(enterLabel('model:anthropic/claude', null)).toBe('Switch model')
    expect(enterLabel('model:anthropic/claude', 'alongside')).toBe('Choose')
    expect(enterLabel('argument:ask/anthropic/claude', null)).toBe('Ask')
    expect(enterLabel('theme:mangle', 'theme')).toBe('Choose')
    expect(enterLabel('setting:Wrap long lines in code', null)).toBe('Turn on or off')
    expect(enterLabel('setting:shortcut:windowShortcuts:new-chat', null)).toBe('Show in Settings')
    expect(enterLabel('', null)).toBeNull()
  })

  it('goes into a folder in Link folder…, and links a recent one or the one you’re in (Liam’s list)', () => {
    expect(enterLabel('folder-into:/Users/me/dev', 'folder')).toBe('Open')
    expect(enterLabel('folder-recent:/Users/me/dev/pockagent', 'folder')).toBe('Open')
    expect(enterLabel('folder:/Users/me/dev/pockagent', 'folder')).toBe('Link')
    expect(enterLabel('folder-here:/Users/me/dev', 'folder')).toBe('Link')
  })
})
