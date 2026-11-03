import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const settingsApi = ({ settings, applySettings, emit }: AppContext): ApiGroups['settings'] => ({
  get: async () => settings.settings,
  update: async (patch) => {
    const next = settings.update(patch)
    applySettings(next)
    emit({ type: 'settings-changed', settings: next })
    return next
  },
})
