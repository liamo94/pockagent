import { systemPreferences } from 'electron'
import type { ApiGroups } from '@shared/api'

/** Voice input (10.4): macOS asks once whether pockagent may use the microphone. */
export const voiceApi = (): ApiGroups['voice'] => ({
  allowMicrophone: async () => {
    if (process.platform !== 'darwin') return true
    if (systemPreferences.getMediaAccessStatus('microphone') === 'granted') return true
    return systemPreferences.askForMediaAccess('microphone')
  },
})
