import { fetchImage } from '@core/lib/fetch-image'
import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const imagesApi = ({ providers, store }: Pick<AppContext, 'providers' | 'store'>): ApiGroups['images'] => ({
  fetch: (url) => fetchImage(String(url)),
  // A picture kept in a chat, for Save on one a model made: the window can show
  // pockagent-attachment:// but not fetch it, as a file:// page can't fetch another scheme.
  kept: async (id) => {
    const found = await store.getAttachmentData(String(id))
    return found?.kind === 'image' ? { mediaType: found.mediaType, data: found.data } : null
  },
  // The image models make_image can use (14.6), for Settings → Tools.
  makers: async () =>
    (await providers.imageModels()).map(({ ref, name, price }) => ({
      providerId: ref.providerId,
      provider: providers.name(ref.providerId),
      name,
      ...(price && { price }),
    })),
})
