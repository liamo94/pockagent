import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from './settings'
import { SETTING_ENTRIES, settingEntry, settingValue } from './setting-entries'

describe('settings in ⌘K', () => {
  it('says what each is set to', () => {
    const settings = { ...DEFAULT_SETTINGS, wrapCode: true, cacheTtl: '1h' as const }
    expect(settingValue(settingEntry('Wrap long lines in code')!, settings)).toBe('On')
    expect(settingValue(settingEntry('Prompt cache')!, settings)).toBe('1 hour')
    expect(settingValue(settingEntry('Default model')!, settings)).toBeNull()
  })

  it('names each setting once, and only flips what can be undone', () => {
    const labels = SETTING_ENTRIES.map((e) => e.label)
    expect(new Set(labels).size).toBe(labels.length)
    expect(settingEntry('Recovery code')?.kind).toBe('jump')
    expect(settingEntry('Add another key')?.kind).toBe('jump')
  })
})
