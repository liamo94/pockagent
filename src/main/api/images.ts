import { fetchImage } from '@core/lib/fetch-image'
import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const imagesApi = ({ providers }: Pick<AppContext, 'providers'>): ApiGroups['images'] => ({
  fetch: (url) => fetchImage(String(url)),
  // The image models make_image can use (14.6), for Settings → Tools.
  makers: async () =>
    (await providers.imageModels()).map(({ ref, name, price }) => ({
      providerId: ref.providerId,
      provider: providers.name(ref.providerId),
      name,
      ...(price && { price }),
    })),
})
