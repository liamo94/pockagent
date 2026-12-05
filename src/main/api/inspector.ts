import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const inspectorApi = ({ recorder }: AppContext): ApiGroups['inspector'] => ({
  list: async () => recorder.summaries(),
  get: async (id) => recorder.get(id),
})
