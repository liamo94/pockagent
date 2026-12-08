import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const previewsApi = ({ previews }: AppContext): ApiGroups['previews'] => ({
  open: async (kind, code, web) => previews.add(kind, code, web === true),
})
