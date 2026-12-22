import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const commandLineApi = ({ commandLine, settings }: AppContext): ApiGroups['commandLine'] => ({
  status: async () =>
    settings.settings.commandLine ? { command: commandLine.command, onPath: await commandLine.onPath() } : null,
  addToPath: () => commandLine.addToPath(),
})
