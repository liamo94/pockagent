import { describe, expect, it } from 'vitest'
import { SETTING_ENTRIES, settingKey } from './setting-entries'
import { pageToShow, SETTINGS_PAGES } from './settings-pages'

describe('Settings pages (12.20)', () => {
  it('puts every setting ⌘K can show on a page that has its section', () => {
    for (const entry of SETTING_ENTRIES) {
      const page = SETTINGS_PAGES.find((p) => p.id === pageToShow(settingKey(entry)))!
      expect(page.sections as readonly string[], entry.label).toContain(entry.section)
    }
  })

  it('opens a section asked for by its title, and names each section once', () => {
    expect(pageToShow('MCP servers')).toBe('tools')
    expect(pageToShow('Vault')).toBe('projects')
    const sections = SETTINGS_PAGES.flatMap((p) => p.sections)
    expect(new Set(sections).size).toBe(sections.length)
    expect(sections).toHaveLength(23)
  })
})
