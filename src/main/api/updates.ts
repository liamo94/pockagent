import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const updatesApi = ({ updates, recordings }: AppContext): ApiGroups['updates'] => ({
  status: async () => updates.current(),
  check: () => updates.check(),
  restart: async () => updates.restart(),
  cancelRestart: async () => updates.cancelRestart(),
  recording: (id, on) => {
    if (typeof id !== 'string') return
    if (on) recordings.add(id)
    else recordings.delete(id)
    updates.runningChanged()
  },
})
