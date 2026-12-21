import { settingEntry } from './setting-entries'

/**
 * Settings' pages (12.20), like System Settings': its sections, by title, grouped so one page
 * shows at a time. The sections keep their titles (`data-section`), which ⌘K's settings name.
 * Each page opens with a line on what's there (12.29).
 */
export const SETTINGS_PAGES = [
  {
    id: 'providers',
    title: 'Providers',
    about: 'The models pockagent can use: your plans, your keys, and models on this Mac.',
    sections: ['Providers', 'Add a provider'],
  },
  {
    id: 'chat',
    title: 'Chat',
    about: 'How new chats start, and what goes with every one: instructions, personas, prompts and memory.',
    sections: ['Chat', 'Saved prompts', 'Personas', 'Memory'],
  },
  {
    id: 'projects',
    title: 'Projects',
    about: 'Folders of chats with instructions of their own, your tags, and where notes are saved.',
    sections: ['Projects', 'Tags', 'Vault'],
  },
  {
    id: 'appearance',
    title: 'Appearance',
    about: 'Light or dark, the theme, the text, and how much fits on screen.',
    sections: ['Appearance'],
  },
  {
    id: 'shortcuts',
    title: 'Shortcuts',
    about: 'Keys that work from any app, and keys inside pockagent.',
    sections: ['Shortcuts anywhere', 'Shortcuts in pockagent'],
  },
  {
    id: 'tools',
    title: 'Tools',
    about: 'What models can do besides write: search, read pages, run code, use your Mac, MCP servers and skills.',
    sections: ['Models', 'Tools', 'MCP servers', 'Skills', 'Plugins'],
  },
  {
    id: 'audio',
    title: 'Audio',
    about: 'Speaking your messages, and hearing replies read aloud.',
    sections: ['Audio'],
  },
  {
    id: 'usage',
    title: 'Usage',
    about: 'What your chats have used, and a limit that warns you.',
    sections: ['Usage'],
  },
  {
    id: 'privacy',
    title: 'Privacy',
    about: 'What leaves this Mac, what pockagent keeps, and your data: export, backups and deleting it.',
    sections: ['Privacy', 'Data'],
  },
  {
    id: 'general',
    title: 'General',
    about: 'Notifications, what the composer offers, starting at login, and developer settings.',
    sections: ['General', 'Developer'],
  },
  {
    id: 'about',
    title: 'About',
    about: 'Which version of pockagent this is, its updates, and what’s new in it.',
    sections: ['About'],
  },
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
