import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const inspectorApi = ({ recorder, chats }: AppContext): ApiGroups['inspector'] => ({
  list: async () => recorder.summaries(),
  get: async (id) => recorder.get(id),
  replay: async (id, options) => {
    // A replay only shows in the inspector, so there's no point without the recorder.
    if (!recorder.on) throw new Error('Turn on Record requests to send a request again.')
    const request = recorder.get(id)
    if (!request) throw new Error('That request is no longer kept, so it can’t be sent again.')
    await chats.replay(request, options)
  },
  stopReplay: async (run) => chats.stopReplay(run),
  keepReplay: async (id) => {
    const request = recorder.get(id)
    if (!request) throw new Error('That replay is no longer kept, so it can’t be saved.')
    await chats.keepReplay(request)
  },
})
