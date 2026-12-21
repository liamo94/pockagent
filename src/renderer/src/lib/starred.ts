import { toast } from 'sonner'
import { MAX_STARRED, starNumber, toggleStarred } from '@shared/model-ref'
import type { ModelRef } from '@shared/types'
import { api, reportErrors } from './api'
import { formatShortcut, modelName } from './format'
import { useStore } from './store'

/**
 * Saves the starred list, in the store first: two stars clicked before main answers both count,
 * each built on the last. Main's settings-changed then brings the same list back.
 */
export function setStarred(starredModels: ModelRef[], said: string): void {
  const { settings } = useStore.getState()
  if (!settings) return
  useStore.setState({ settings: { ...settings, starredModels } })
  reportErrors(api.settings.update({ starredModels }).then(() => void toast(said)))
}

/** Stars `model` (Liam: "Starred models"), giving it the next of ⌥⌘1 to ⌥⌘9, or unstars it. */
export function toggleStar(model: ModelRef): void {
  const { settings, models } = useStore.getState()
  if (!settings) return
  const starred = toggleStarred(settings.starredModels, model)
  const name = modelName(models, model)
  if (!starred) return void toast(`You can star ${MAX_STARRED} models. Unstar one first.`)
  const n = starNumber(starred, model)
  const keys = n && settings.windowShortcuts[`starred-model-${n}`]
  setStarred(
    starred,
    !n ? `Unstarred ${name}.` : keys ? `Starred: ${formatShortcut(keys)} switches to ${name}.` : `Starred ${name}.`,
  )
}

/** `model`'s number among the starred, 1 to 9, and its keys (⌥⌘2), or null when it isn't starred. */
export function useStar(model: ModelRef): { n: number; keys: string | null } | null {
  const n = useStore((s) => (s.settings ? starNumber(s.settings.starredModels, model) : null))
  const keys = useStore((s) => (n ? s.settings?.windowShortcuts[`starred-model-${n}`] : null))
  return n ? { n, keys: keys ? formatShortcut(keys) : null } : null
}
