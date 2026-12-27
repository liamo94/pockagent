import { describe, expect, it } from 'vitest'
import { settingKey } from './setting-entries'
import { searchSettings, type SettingsSearchResult } from './settings-search'

const names = (results: SettingsSearchResult[]): string[] =>
  results.map((r) => (r.kind === 'page' ? `page:${r.id}` : settingKey(r.entry)))

describe('searching Settings', () => {
  it('finds nothing for nothing', () => {
    expect(searchSettings('  ')).toEqual([])
  })

  it('lists a page by its name before its settings', () => {
    const found = names(searchSettings('appearance'))
    expect(found[0]).toBe('page:appearance')
    expect(found).toContain('Appearance')
  })

  it('finds a setting by a word about it, not letters picked out of it', () => {
    expect(names(searchSettings('cache'))).toContain('Prompt cache')
    expect(names(searchSettings('system prompt'))).toContain('Custom instructions')
    expect(names(searchSettings('trip'))).not.toContain('Transcribe audio with')
  })

  it('lists shortcuts after settings, and first when you ask for one', () => {
    const isShortcut = (r: SettingsSearchResult): boolean => r.kind === 'setting' && r.entry.kind === 'shortcut'
    const found = searchSettings('new chat')
    const firstShortcut = found.findIndex(isShortcut)
    expect(firstShortcut).toBeGreaterThan(0)
    expect(found.slice(firstShortcut).every(isShortcut)).toBe(true)
    const asked = searchSettings('shortcut for new chat')
    expect(asked.length).toBeGreaterThan(0)
    expect(asked.every(isShortcut)).toBe(true)
    expect(asked[0]!.match).toBe('new chat')
  })

  it('still finds settings when "key" reads as asking for a shortcut', () => {
    expect(names(searchSettings('api key'))).toContain('Add another key')
  })

  it('finds the Shortcuts page for "shortcuts" alone', () => {
    expect(names(searchSettings('shortcuts'))[0]).toBe('page:shortcuts')
  })
})
