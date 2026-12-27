import { fuzzySort, matchesWords } from './fuzzy'
import { SETTING_ENTRIES, settingWords, shortcutQuery, type SettingEntry } from './setting-entries'
import { SETTINGS_PAGES, type SettingsPageId } from './settings-pages'

/** What Settings' search found: a page by its name, or a setting (`SETTING_ENTRIES`). */
export type SettingsSearchResult = { kind: 'page'; id: SettingsPageId } | { kind: 'setting'; entry: SettingEntry }

/**
 * Settings' own search (Liam, 27 December 2026), from the list ⌘K's settings use: pages whose
 * name matches, then settings, then shortcuts. Words have to match as they do in ⌘K ("trip"
 * doesn't find "transcription" by its letters). A search that asks for a shortcut ("shortcut
 * for new chat") lists only shortcuts, as ⌘K does, with `search` the rest of it.
 */
export function searchSettings(query: string): { search: string; results: SettingsSearchResult[] } {
  const trimmed = query.trim()
  if (!trimmed) return { search: '', results: [] }
  // "shortcuts" alone asks for nothing in particular, so it finds the Shortcuts page.
  const asked = shortcutQuery(trimmed) || null
  const search = asked ?? trimmed
  const found = (entries: SettingEntry[]): SettingsSearchResult[] =>
    fuzzySort(
      entries.filter((e) => matchesWords(search, settingWords(e))),
      search,
      settingWords,
    ).map((entry) => ({ kind: 'setting', entry }))
  const shortcuts = found(SETTING_ENTRIES.filter((e) => e.kind === 'shortcut'))
  if (asked !== null) return { search, results: shortcuts }
  const pages = fuzzySort(
    SETTINGS_PAGES.filter((p) => matchesWords(search, p.title)),
    search,
    (p) => p.title,
  ).map((p): SettingsSearchResult => ({ kind: 'page', id: p.id }))
  return { search, results: [...pages, ...found(SETTING_ENTRIES.filter((e) => e.kind !== 'shortcut')), ...shortcuts] }
}
