import { fuzzySort, matchesWords } from './fuzzy'
import { SETTING_ENTRIES, settingWords, shortcutQuery, type SettingEntry } from './setting-entries'
import { SETTINGS_PAGES, type SettingsPageId } from './settings-pages'

/**
 * What Settings' search found: a page by its name, or a setting (`SETTING_ENTRIES`), with the
 * words it matched, for the letters to show in bold.
 */
export type SettingsSearchResult = { match: string } & (
  { kind: 'page'; id: SettingsPageId } | { kind: 'setting'; entry: SettingEntry }
)

/**
 * Settings' own search (Liam, 27 December 2026), from the list ⌘K's settings use: pages whose
 * name matches, then settings, then shortcuts. Words have to match as they do in ⌘K ("trip"
 * doesn't find "transcription" by its letters). A search that asks for a shortcut ("shortcut
 * for new chat") lists the shortcuts the rest of it finds first. Settings are still searched
 * with every word, as "key" also asks for a shortcut and "api key" is Add another key.
 */
export function searchSettings(query: string): SettingsSearchResult[] {
  const search = query.trim()
  if (!search) return []
  // "shortcuts" alone asks for nothing in particular, so it finds the Shortcuts page.
  const asked = shortcutQuery(search) || null
  const found = (entries: SettingEntry[], match: string): SettingsSearchResult[] =>
    fuzzySort(
      entries.filter((e) => matchesWords(match, settingWords(e))),
      match,
      settingWords,
    ).map((entry) => ({ kind: 'setting', entry, match }))
  const pages = fuzzySort(
    SETTINGS_PAGES.filter((p) => matchesWords(search, p.title)),
    search,
    (p) => p.title,
  ).map((p): SettingsSearchResult => ({ kind: 'page', id: p.id, match: search }))
  const settings = found(
    SETTING_ENTRIES.filter((e) => e.kind !== 'shortcut'),
    search,
  )
  const shortcuts = found(
    SETTING_ENTRIES.filter((e) => e.kind === 'shortcut'),
    asked ?? search,
  )
  return asked ? [...shortcuts, ...pages, ...settings] : [...pages, ...settings, ...shortcuts]
}
