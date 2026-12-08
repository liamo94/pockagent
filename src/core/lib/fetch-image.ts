import { siteOf } from '@shared/pages'
import { isReplyImageType, MAX_REPLY_IMAGE_BYTES } from '@shared/reply-images'
import { mediaTypeOf, readBody, webGet } from './web-fetch'

/**
 * Fetches an image a reply shows from the web, once you click to load it (shared/reply-images.ts),
 * as a signed-out visitor. Only images, and only up to 10 MB. Throws a sentence to show you.
 */
export async function fetchImage(
  url: string,
  fetch: typeof globalThis.fetch = globalThis.fetch,
): Promise<{ mediaType: string; data: Uint8Array }> {
  const response = await webGet(url, 'image/avif,image/webp,image/png,image/svg+xml,image/*;q=0.8', fetch)
  const mediaType = mediaTypeOf(response, '')
  if (!isReplyImageType(mediaType)) {
    await response.body?.cancel()
    throw new Error(`${siteOf(url)} sent ${mediaType ? `a ${mediaType} file` : 'something'}, not an image.`)
  }
  const data = await readBody(response, MAX_REPLY_IMAGE_BYTES, 'That image is over 10 MB, too large to show.')
  return { mediaType, data }
}
