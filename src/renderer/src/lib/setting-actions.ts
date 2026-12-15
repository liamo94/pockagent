import { toast } from 'sonner'
import type { SettingEntry } from '@shared/setting-entries'
import { keepChatsFor, type KeepChats, type Settings } from '@shared/settings'
import { api, reportErrors } from './api'
import { useStore } from './store'
import { settingKey } from '@shared/setting-entries'

/** A setting changed from ⌘K (8.15f), with a toast saying what it is now and Undo. */
async function change(entry: SettingEntry, patch: Partial<Settings>, now: string): Promise<void> {
  const settings = useStore.getState().settings
  if (!settings) return
  const before = Object.fromEntries(Object.keys(patch).map((key) => [key, settings[key as keyof Settings]]))
  await api.settings.update(patch)
  toast(`${entry.label}: ${now}`, {
    action: { label: 'Undo', onClick: () => reportErrors(api.settings.update(before as Partial<Settings>)) },
  })
}

/** Turns a switch on or off. */
export function flipSetting(entry: Extract<SettingEntry, { kind: 'switch' }>): Promise<void> {
  const on = !useStore.getState().settings?.[entry.key]
  return change(entry, { [entry.key]: on }, on ? 'On' : 'Off')
}

/**
 * Picks one of a setting's choices. A shorter Keep chats that would erase chats now opens
 * Settings at its row instead, which says how many and asks first, as they can't come back.
 */
export async function chooseSetting(entry: Extract<SettingEntry, { kind: 'choice' }>, value: string): Promise<void> {
  const settings = useStore.getState().settings
  if (!settings) return
  if (entry.key === 'keepChats') {
    const now = keepChatsFor(settings.keepChats)
    const then = keepChatsFor(value as KeepChats)
    if (then !== null && (now === null || then < now) && (await api.chats.countUnused(value as KeepChats)) > 0) {
      return useStore.getState().showSetting(settingKey(entry))
    }
  }
  const name = entry.options.find((o) => o.value === value)?.name ?? value
  await change(entry, { [entry.key]: value } as Partial<Settings>, name)
}
