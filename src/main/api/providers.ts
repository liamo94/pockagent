import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const providersApi = ({ providers }: AppContext): ApiGroups['providers'] => ({
  list: async () => providers.list(),
  addKey: (providerId, key) => providers.addKey(providerId, key),
  connect: (providerId) => providers.connect(providerId),
  disconnect: async (providerId) => providers.disconnect(providerId),
  refreshModels: () => providers.refreshModels(),
  defaultModel: async () => providers.defaultModel(),
})
