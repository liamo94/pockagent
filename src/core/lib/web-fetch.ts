import { isWebUrl, siteOf } from '@shared/pages'

/**
 * Fetching from the web as a signed-out visitor: what a page from a link (core/ai/context/web-page.ts)
 * and an image in a reply (fetch-image.ts) share. No cookies or referrer go with a request.
 */

/** Gives up on a site that doesn't answer in this long. */
const TIMEOUT_MS = 15_000

/**
 * A browser's User-Agent: plenty of sites refuse requests that don't look like one. It still says
 * pockagent at the end.
 */
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0 Safari/537.36 pockagent'

/**
 * Requests `url`, following redirects, and resolves to the response once it says OK. Throws a
 * sentence to show you: not a web address, no answer, or the status it gave.
 */
export async function webGet(url: string, accept: string, fetch: typeof globalThis.fetch): Promise<Response> {
  if (!isWebUrl(url)) throw new Error(`${url} isn’t a web address pockagent can fetch.`)
  const site = siteOf(url)
  let response: Response
  try {
    response = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'user-agent': USER_AGENT, accept },
    })
  } catch (error) {
    const timedOut = (error as Error).name === 'TimeoutError'
    throw new Error(timedOut ? `${site} didn’t answer within 15 seconds.` : `${site} couldn’t be reached.`, {
      cause: error,
    })
  }
  if (!response.ok)
    throw new Error(`${site} said ${response.status}${response.statusText ? ` ${response.statusText}` : ''}.`)
  return response
}

/** The response's media type, like `image/png`, without its parameters. */
export const mediaTypeOf = (response: Response, fallback: string): string =>
  (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase() || fallback

/**
 * Reads a response's body, up to `max` bytes. Past that, it throws `tooBig` if given, or keeps
 * what it read so far.
 */
export async function readBody(response: Response, max: number, tooBig?: string): Promise<Uint8Array> {
  const reader = response.body?.getReader()
  if (!reader) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (size + value.byteLength > max) {
      await reader.cancel()
      if (tooBig) throw new Error(tooBig)
      chunks.push(value.subarray(0, max - size))
      size = max
      break
    }
    chunks.push(value)
    size += value.byteLength
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.byteLength
  }
  return bytes
}
