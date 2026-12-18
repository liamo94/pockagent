import { systemPreferences } from 'electron'
import type { ApiGroups } from '@shared/api'
import { resolveSettings } from '@shared/settings'
import type { AppContext } from '../app-context'

export const settingsApi = ({ settings, applySettings, emit, dev }: AppContext): ApiGroups['settings'] => ({
  get: async () => resolveSettings(settings.settings, dev),
  update: async (patch) => {
    const next = settings.update(patch)
    applySettings(next)
    const shown = resolveSettings(next, dev)
    emit({ type: 'settings-changed', settings: shown })
    return shown
  },
  macAccent: async () => macAccent(),
})

/** Electron gives it as `rrggbbaa`. */
export const macAccent = (): string => `#${systemPreferences.getAccentColor().slice(0, 6).toLowerCase()}`
