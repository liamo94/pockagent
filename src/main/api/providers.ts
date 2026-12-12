import type { ApiGroups } from '@shared/api'
import { resolveSettings } from '@shared/settings'
import type { AppContext } from '../app-context'
import { platform } from '../platform'

export const providersApi = ({ providers, settings, emit, dev }: AppContext): ApiGroups['providers'] => {
  // Keys' names and limits are settings (8.16a), so the window hears of a change as it does any setting's.
  const told = async <T>(done: T | Promise<T>): Promise<T> => {
    const result = await done
    emit({ type: 'settings-changed', settings: resolveSettings(settings.settings, dev) })
    return result
  }
  return {
    list: () => providers.list(),
    addKey: (providerId, key, name) => told(providers.addKey(providerId, key, name)),
    renameKey: (providerId, name) => told(providers.renameKey(providerId, name)),
    setKeyLimit: (providerId, limit) => told(providers.setKeyLimit(providerId, limit)),
    connect: (providerId, address) => providers.connect(providerId, address),
    start: (providerId) => providers.start(providerId, (name, command) => platform.openApp(name, command)),
    disconnect: (providerId) => told(providers.disconnect(providerId)),
    refreshModels: () => providers.refreshModels(),
    defaultModel: () => providers.defaultModel(),
    allModels: (providerId) => providers.allModels(providerId),
    models: () => providers.models(),
    showModels: async (providerId, modelIds) => providers.showModels(providerId, modelIds),
  }
}
