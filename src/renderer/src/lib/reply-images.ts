import { api } from './api'

/**
 * Web images in replies, fetched by main once you click to load them (shared/reply-images.ts),
 * kept as blob addresses the window may show. The last few dozen are kept, so one in a message
 * drawn again (MessageList) shows at once rather than loading again.
 */
export interface LoadedImage {
  url: string
  mediaType: string
  data: Uint8Array
}

const loaded = new Map<string, { image: Promise<LoadedImage>; done?: LoadedImage }>()
const KEEP = 40

export function loadImage(src: string): Promise<LoadedImage> {
  const found = loaded.get(src)
  if (found) {
    loaded.delete(src)
    loaded.set(src, found)
    return found.image
  }
  const entry: { image: Promise<LoadedImage>; done?: LoadedImage } = {
    image: api.images.fetch(src).then(({ mediaType, data }) => ({
      url: URL.createObjectURL(new Blob([new Uint8Array(data)], { type: mediaType })),
      mediaType,
      data,
    })),
  }
  void entry.image.then(
    (image) => (entry.done = image),
    // Failed: try again next time.
    () => loaded.delete(src),
  )
  loaded.set(src, entry)
  if (loaded.size > KEEP) {
    const [oldest, old] = loaded.entries().next().value!
    loaded.delete(oldest)
    if (old.done) URL.revokeObjectURL(old.done.url)
  }
  return entry.image
}

/** The image if it's loaded already, straight away. */
export const loadedImage = (src: string): LoadedImage | undefined => loaded.get(src)?.done

/** An image (from any address the window can show) as a PNG at its own size, for Copy image. */
export async function imagePng(url: string): Promise<Uint8Array> {
  const image = new Image()
  image.src = url
  await image.decode()
  const canvas = new OffscreenCanvas(image.naturalWidth || 300, image.naturalHeight || 150)
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())
}
