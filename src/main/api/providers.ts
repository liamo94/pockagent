import { homedir } from 'node:os'
import type { ApiGroups } from '@shared/api'
import { resolveSettings } from '@shared/settings'
import type { AppContext } from '../app-context'
import { platform } from '../platform'

export const providersApi = ({ providers, settings, emit, dev, chatWindow }: AppContext): ApiGroups['providers'] => {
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
    addLogin: (providerId, name, folder) =>
      told(providers.addLogin(providerId, name, (url) => emit({ type: 'sign-in-page', url }), folder)),
    stopSignIn: async () => providers.stopSignIn(),
    pickLoginFolder: async () => {
      const [path] = await chatWindow.openDialog({
        title: 'Choose a Claude Code config folder',
        defaultPath: homedir(),
        properties: ['openDirectory', 'showHiddenFiles'],
        buttonLabel: 'Use',
      })
      return path ?? null
    },
    start: (providerId) => providers.start(providerId, (name, command) => platform.openApp(name, command)),
    disconnect: (providerId) => told(providers.disconnect(providerId)),
    refreshModels: () => providers.refreshModels(),
    detect: () => providers.detect(),
    warm: (model) => providers.warm(model),
    defaultModel: () => providers.defaultModel(),
    allModels: (providerId) => providers.allModels(providerId),
    models: () => providers.models(),
    showModels: async (providerId, modelIds) => providers.showModels(providerId, modelIds),
  }
}
