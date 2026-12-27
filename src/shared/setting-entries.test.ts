import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from './settings'
import { SETTING_ENTRIES, settingEntry, settingKey, settingValue, shortcutQuery } from './setting-entries'

describe('settings in ⌘K', () => {
  it('says what each is set to', () => {
    const settings = { ...DEFAULT_SETTINGS, wrapCode: true, cacheTtl: '1h' as const }
    expect(settingValue(settingEntry('Wrap long lines in code')!, settings)).toBe('On')
    expect(settingValue(settingEntry('Prompt cache')!, settings)).toBe('1 hour')
    expect(settingValue(settingEntry('Default model')!, settings)).toBeNull()
  })

  it('names each setting once, and only flips what can be undone', () => {
    const keys = SETTING_ENTRIES.map(settingKey)
    expect(new Set(keys).size).toBe(keys.length)
    expect(settingEntry('Recovery code')?.kind).toBe('jump')
    expect(settingEntry('Add another key')?.kind).toBe('jump')
  })
})

describe('shortcuts as settings (12.19)', () => {
  it('reads a search that asks for a shortcut', () => {
    expect(shortcutQuery('shortcut for new chat')).toBe('new chat')
    expect(shortcutQuery('new chat keys')).toBe('new chat')
    expect(shortcutQuery('shortcuts')).toBe('')
    expect(shortcutQuery('new chat')).toBeNull()
  })

  it('has an entry per row in Settings, labelled as the row is', () => {
    const shortcuts = SETTING_ENTRIES.filter((e) => e.kind === 'shortcut')
    expect(shortcuts.find((e) => e.label === 'New chat' && e.section === 'Shortcuts in pockagent')).toBeTruthy()
    expect(shortcuts.find((e) => e.label === 'Go to bookmarked chat 1–9')).toBeTruthy()
    expect(shortcuts.some((e) => e.label.startsWith('Go to bookmarked chat 2'))).toBe(false)
    expect(shortcuts.some((e) => e.section === 'Shortcuts anywhere')).toBe(true)
  })
})
