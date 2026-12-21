import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const problemsApi = ({ crashes, reportProblem }: AppContext): ApiGroups['problems'] => ({
  crash: async () => crashes.current(),
  report: () => reportProblem(),
})
