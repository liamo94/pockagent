import { CheckIcon, SettingsIcon } from 'lucide-react'
import { fuzzySort, matchesWords } from '@shared/fuzzy'
import {
  SETTING_ENTRIES,
  settingEntry,
  settingKey,
  settingValue,
  settingWords,
  shortcutQuery,
  type SettingEntry,
} from '@shared/setting-entries'
import { formatShortcut } from '@/lib/format'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { reportErrors } from '@/lib/api'
import { chooseSetting, flipSetting } from '@/lib/setting-actions'
import { useStore } from '@/lib/store'
import type { PageProps } from './pages'
import { Matched } from './matched'

/** How many settings the top level shows as you type. */
const TOP_LEVEL_SETTINGS = 4

/** What picking a setting does: flip a switch, list a choice's options, or open its row. */
export function pickSetting(entry: SettingEntry): void {
  const { showSetting, chooseSetting: listChoices } = useStore.getState()
  if (entry.kind === 'switch') reportErrors(flipSetting(entry))
  else if (entry.kind === 'choice') listChoices(settingKey(entry))
  else showSetting(settingKey(entry))
}

/**
 * Settings in ⌘K (8.15f): the ones the search finds, a few at the top level, or `all` of them
 * with `,` first. Each says what it's set to, and which section it's in. At the top level a
 * setting has to match on words, not letters picked out in order ("trip" in "transcription").
 */
export function SettingsResults({ query, close, all = false }: PageProps & { all?: boolean }) {
  const settings = useStore((s) => s.settings)
  if (!settings) return null
  // "shortcut for new chat" finds that command's shortcut (12.19); otherwise shortcuts stay out.
  const asked = shortcutQuery(query) || null
  const search = asked ?? query
  const entries = SETTING_ENTRIES.filter(
    (e) => (e.kind === 'shortcut') === (asked !== null) && (all || matchesWords(search, settingWords(e))),
  )
  const shown = fuzzySort(entries, search, settingWords).slice(0, all ? undefined : TOP_LEVEL_SETTINGS)
  if (shown.length === 0) return null
  return (
    <CommandGroup heading="Settings">
      {shown.map((entry) => {
        const value = settingValue(entry, settings)
        return (
          <CommandItem
            key={settingKey(entry)}
            value={`setting:${settingKey(entry)}`}
            // A choice opens its list in ⌘K, so it doesn't close it.
            onSelect={() => (entry.kind === 'choice' ? pickSetting(entry) : close(() => pickSetting(entry)))}
          >
            <SettingsIcon />
            <span className="min-w-0 flex-1 truncate">
              <Matched text={entry.label} query={search} />{' '}
              <span className="text-xs text-muted-foreground">· {entry.section}</span>
            </span>
            {value && (
              <span className="shrink-0 text-xs text-muted-foreground">
                {entry.kind === 'shortcut' && value !== 'None' ? formatShortcut(value) : value}
              </span>
            )}
          </CommandItem>
        )
      })}
    </CommandGroup>
  )
}

/** A setting's choices (8.15f), the current one ticked. */
export function SettingChoicePage({ query, close }: PageProps) {
  const label = useStore((s) => s.settingChoice)
  const settings = useStore((s) => s.settings)
  const entry = label ? settingEntry(label) : undefined
  if (entry?.kind !== 'choice' || !settings) return null
  const current = String(settings[entry.key])
  // Theme's choices are the built-in ones and yours, which only settings know.
  const choices =
    entry.key === 'theme'
      ? [...entry.options, ...settings.customThemes.map((t) => ({ value: t.id, name: t.name }))]
      : entry.options
  return (
    <CommandGroup heading={entry.label}>
      {fuzzySort(choices, query, (o) => o.name).map((option) => (
        <CommandItem
          key={option.value}
          value={`setting-choice:${option.value}`}
          onSelect={() => close(() => reportErrors(chooseSetting(entry, option.value)))}
        >
          <span className="flex-1">{option.name}</span>
          {option.value === current && <CheckIcon className="text-foreground" />}
        </CommandItem>
      ))}
    </CommandGroup>
  )
}
