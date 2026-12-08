import type { PreviewKind } from '@shared/html-preview'
import { api } from './api'

/**
 * The addresses main gave previews (main/previews.ts), by what they show, so a block drawn again
 * (MessageList drops messages scrolled far away) loads the same page, and how tall each was, so it
 * comes back at that height rather than growing into it.
 */
const addresses = new Map<string, { url: Promise<string>; done?: string }>()
const heights = new Map<string, number>()
/** Main keeps its last 100 pages; ask again for older ones. */
const KEEP = 90

export function previewUrl(kind: PreviewKind, code: string, web: boolean, scripts: boolean): Promise<string> {
  const key = `${kind}:${web}:${scripts}\n${code}`
  const found = addresses.get(key)
  if (found) {
    addresses.delete(key)
    addresses.set(key, found)
    return found.url
  }
  const entry: { url: Promise<string>; done?: string } = { url: api.previews.open(kind, code, web, scripts) }
  void entry.url.then(
    (url) => (entry.done = url),
    () => addresses.delete(key),
  )
  addresses.set(key, entry)
  if (addresses.size > KEEP) addresses.delete(addresses.keys().next().value!)
  return entry.url
}

/** The preview's address if main has already made it, straight away. */
export const previewUrlNow = (kind: PreviewKind, code: string, web: boolean, scripts: boolean): string | undefined =>
  addresses.get(`${kind}:${web}:${scripts}\n${code}`)?.done

export const lastHeight = (url: string): number | undefined => heights.get(url)
export const keepHeight = (url: string, height: number): void => void heights.set(url, height)
