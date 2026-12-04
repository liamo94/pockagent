import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const commandsApi = ({ commands }: AppContext): ApiGroups['commands'] => ({
  run: (id) => commands.run(id),
})
