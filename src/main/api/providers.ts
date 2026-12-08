import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const providersApi = ({ providers }: AppContext): ApiGroups['providers'] => ({
  list: () => providers.list(),
  addKey: (providerId, key) => providers.addKey(providerId, key),
  connect: (providerId) => providers.connect(providerId),
  disconnect: (providerId) => providers.disconnect(providerId),
  refreshModels: () => providers.refreshModels(),
  defaultModel: () => providers.defaultModel(),
  allModels: (providerId) => providers.allModels(providerId),
  showModels: async (providerId, modelIds) => providers.showModels(providerId, modelIds),
})
