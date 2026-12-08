import { hashText } from './mermaid'
import { foldKey } from './open-folds'
import { isWebUrl, siteOf } from './pages'

/**
 * Images in replies (`![alt](src)`). One from the web only loads when you click it, so reading a
 * reply doesn't tell a server you're there: main fetches it (core/lib/fetch-image.ts) and hands
 * the UI its bytes. One written into the reply as a `data:` image shows straight away.
 */

/** The image types a reply can show, as a web server or a `data:` address names them. */
const TYPES = /^image\/(png|jpeg|gif|webp|avif|svg\+xml)$/

export const isReplyImageType = (mediaType: string): boolean => TYPES.test(mediaType)

/** The most a reply's image can be. */
export const MAX_REPLY_IMAGE_BYTES = 10 * 1024 * 1024

export type ReplyImage =
  /** In the reply itself: shown straight away. */
  | { kind: 'inline'; src: string }
  /** On the web: loads when you click, from `site`. */
  | { kind: 'web'; url: string; site: string }
  /** Anything else (a file, a script, a type it can't show): never loaded. */
  | { kind: 'blocked' }

export function replyImage(src: string): ReplyImage {
  const inline = /^data:([^;,]+)[;,]/i.exec(src)
  if (inline) return isReplyImageType(inline[1]!.toLowerCase()) ? { kind: 'inline', src } : { kind: 'blocked' }
  return isWebUrl(src) ? { kind: 'web', url: src, site: siteOf(src) } : { kind: 'blocked' }
}

/** The store key (shared/open-folds.ts) for a web image you've loaded, by its message and address. */
export const imageKey = (messageId: string, url: string): string => foldKey(messageId, `image-${hashText(url)}`)

/** A name to save an image as: the last part of its address, or "Image". main adds the extension. */
export function imageFileName(src: string): string {
  if (!isWebUrl(src)) return 'Image'
  const last = new URL(src).pathname.split('/').pop() ?? ''
  let name = last
  try {
    name = decodeURIComponent(last)
  } catch {
    // A stray % in the address: keep it as written.
  }
  return name.replace(/\.[^.]*$/, '').trim() || 'Image'
}

/** The type and bytes of a `data:` address, base64 or not; null if it isn't one. */
export function decodeDataUrl(src: string): { mediaType: string; data: Uint8Array } | null {
  const found = /^data:([^,]*?),(.*)$/is.exec(src)
  if (!found) return null
  const [type = '', ...params] = found[1]!.split(';')
  const body = found[2]!
  try {
    const data = params.some((param) => param.toLowerCase() === 'base64')
      ? Uint8Array.from(atob(body.replace(/\s/g, '')), (char) => char.charCodeAt(0))
      : new TextEncoder().encode(decodeURIComponent(body))
    return { mediaType: type.toLowerCase() || 'text/plain', data }
  } catch {
    return null
  }
}
