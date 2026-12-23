import { shell } from 'electron'
import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const problemsApi = ({ crashes, reportProblem, logFile }: AppContext): ApiGroups['problems'] => ({
  crash: async () => crashes.current(),
  report: () => reportProblem(),
  showLog: async () => shell.showItemInFolder(logFile),
})
