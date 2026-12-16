import { settingEntry } from './setting-entries'

/**
 * Settings' pages (12.20), like System Settings': its 21 sections, by title, grouped so one page
 * shows at a time. The sections keep their titles (`data-section`), which ⌘K's settings name.
 */
export const SETTINGS_PAGES = [
  { id: 'providers', title: 'Providers', sections: ['Providers'] },
  { id: 'chat', title: 'Chat', sections: ['Chat', 'Saved prompts', 'Personas', 'Memory'] },
  { id: 'projects', title: 'Projects', sections: ['Projects', 'Tags', 'Vault'] },
  { id: 'appearance', title: 'Appearance', sections: ['Appearance'] },
  { id: 'shortcuts', title: 'Shortcuts', sections: ['Shortcuts anywhere', 'Shortcuts in pockagent'] },
  { id: 'tools', title: 'Tools', sections: ['Models', 'Tools', 'MCP servers', 'Skills', 'Plugins'] },
  { id: 'audio', title: 'Audio', sections: ['Audio'] },
  { id: 'usage', title: 'Usage', sections: ['Usage'] },
  { id: 'privacy', title: 'Privacy', sections: ['Privacy', 'Data'] },
  { id: 'general', title: 'General', sections: ['General', 'Developer'] },
] as const

export type SettingsPageId = (typeof SETTINGS_PAGES)[number]['id']

/** The page a section is on, or Providers for one that isn't listed. */
export function pageOfSection(section: string): SettingsPageId {
  return SETTINGS_PAGES.find((p) => (p.sections as readonly string[]).includes(section))?.id ?? 'providers'
}

/**
 * The page to open for what ⌘K or a button asks to show: a setting's key (`settingKey`), or a
 * section's title ("MCP servers").
 */
export const pageToShow = (keyOrSection: string): SettingsPageId =>
  pageOfSection(settingEntry(keyOrSection)?.section ?? keyOrSection)
