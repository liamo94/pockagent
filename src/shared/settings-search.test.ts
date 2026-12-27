import { describe, expect, it } from 'vitest'
import { settingKey } from './setting-entries'
import { searchSettings, type SettingsSearchResult } from './settings-search'

const names = (results: SettingsSearchResult[]): string[] =>
  results.map((r) => (r.kind === 'page' ? `page:${r.id}` : settingKey(r.entry)))

describe('searching Settings', () => {
  it('finds nothing for nothing', () => {
    expect(searchSettings('  ').results).toEqual([])
  })

  it('lists a page by its name before its settings', () => {
    const found = names(searchSettings('appearance').results)
    expect(found[0]).toBe('page:appearance')
    expect(found).toContain('Appearance')
  })

  it('finds a setting by a word about it, not letters picked out of it', () => {
    expect(names(searchSettings('cache').results)).toContain('Prompt cache')
    expect(names(searchSettings('system prompt').results)).toContain('Custom instructions')
    expect(names(searchSettings('trip').results)).not.toContain('Transcribe audio with')
  })

  it('lists shortcuts after settings, and only shortcuts when you ask for one', () => {
    const found = searchSettings('new chat').results
    const firstShortcut = found.findIndex((r) => r.kind === 'setting' && r.entry.kind === 'shortcut')
    expect(firstShortcut).toBeGreaterThan(-1)
    expect(found.slice(firstShortcut).every((r) => r.kind === 'setting' && r.entry.kind === 'shortcut')).toBe(true)
    const asked = searchSettings('shortcut for new chat')
    expect(asked.search).toBe('new chat')
    expect(asked.results.length).toBeGreaterThan(0)
    expect(asked.results.every((r) => r.kind === 'setting' && r.entry.kind === 'shortcut')).toBe(true)
  })

  it('finds the Shortcuts page for "shortcuts" alone', () => {
    expect(names(searchSettings('shortcuts').results)[0]).toBe('page:shortcuts')
  })
})
