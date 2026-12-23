import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const usageApi = ({ store, spending }: AppContext): ApiGroups['usage'] => ({
  list: (since) => store.listUsage(Number(since) || 0),
  stops: (model) => spending.stops(String(model?.providerId)),
  keepGoing: (model) => spending.keepGoing(String(model?.providerId)),
})
