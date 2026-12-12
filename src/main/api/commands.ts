import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const commandsApi = ({ commands, state }: AppContext): ApiGroups['commands'] => ({
  run: (id) => commands.run(id),
  picks: async () => state.picks(),
  picked: async (key) => state.addPick(key),
})
