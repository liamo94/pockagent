import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const commandsApi = ({ commands, state }: AppContext): ApiGroups['commands'] => ({
  run: (id) => commands.run(id),
  recent: async () => state.recentCommands(),
  addRecent: async (id) => state.addRecentCommand(id),
})
