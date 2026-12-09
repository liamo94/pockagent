import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const previewsApi = ({ previews, settings }: AppContext): ApiGroups['previews'] => ({
  // In local-only mode (7.6) a preview can't load from the internet.
  open: async (kind, code, web, scripts) =>
    previews.add(kind, code, web === true && !settings.settings.localOnly, scripts === true),
})
