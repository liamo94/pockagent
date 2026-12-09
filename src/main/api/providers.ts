import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'
import { platform } from '../platform'

export const providersApi = ({ providers }: AppContext): ApiGroups['providers'] => ({
  list: () => providers.list(),
  addKey: (providerId, key) => providers.addKey(providerId, key),
  connect: (providerId, address) => providers.connect(providerId, address),
  start: (providerId) => providers.start(providerId, (name, command) => platform.openApp(name, command)),
  disconnect: (providerId) => providers.disconnect(providerId),
  refreshModels: () => providers.refreshModels(),
  defaultModel: () => providers.defaultModel(),
  allModels: (providerId) => providers.allModels(providerId),
  models: () => providers.models(),
  showModels: async (providerId, modelIds) => providers.showModels(providerId, modelIds),
})
