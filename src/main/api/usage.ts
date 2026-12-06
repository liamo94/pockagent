import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const usageApi = ({ store }: AppContext): ApiGroups['usage'] => ({
  list: (since) => store.listUsage(Number(since) || 0),
})
