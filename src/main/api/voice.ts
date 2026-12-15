import { systemPreferences } from 'electron'
import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

/** Voice input (10.4): macOS asks once whether pockagent may use the microphone. */
export const voiceApi = ({ chatWindow }: AppContext): ApiGroups['voice'] => ({
  allowMicrophone: async () => {
    if (process.platform !== 'darwin') return true
    if (systemPreferences.getMediaAccessStatus('microphone') === 'granted') return true
    return chatWindow.whileAsking(() => systemPreferences.askForMediaAccess('microphone'))
  },
})
