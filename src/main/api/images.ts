import { fetchImage } from '@core/lib/fetch-image'
import type { ApiGroups } from '@shared/api'

export const imagesApi = (): ApiGroups['images'] => ({
  fetch: (url) => fetchImage(String(url)),
})
