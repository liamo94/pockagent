import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const commandsApi = ({ commands }: AppContext): ApiGroups['commands'] => ({
  list: async () => commands.list(),
  run: (id) => commands.run(id),
})
