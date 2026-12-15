import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const cameFromApi = ({ cameFrom, chatWindow }: AppContext): ApiGroups['cameFrom'] => ({
  // macOS asks whether pockagent may control the app, in a prompt that takes the keyboard.
  allow: () => chatWindow.whileAsking(() => cameFrom(true)),
})
