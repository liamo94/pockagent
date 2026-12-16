import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

/** Reading aloud with OpenAI's voice (12.25), in the voice and at the speed Settings → Audio has. */
export const speechApi = ({ reader, settings }: AppContext): ApiGroups['speech'] => ({
  say: (text, chatId) =>
    reader.say(text, {
      voice: settings.settings.openaiVoice,
      speed: settings.settings.readSpeed,
      ...(chatId && { chatId }),
    }),
})
