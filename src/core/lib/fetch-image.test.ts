import { describe, expect, it } from 'vitest'
import { fetchImage } from './fetch-image'

/** A fetch that answers every request with `body`, and keeps what it was asked. */
function answer(body: ConstructorParameters<typeof Response>[0], type: string, init: ResponseInit = {}) {
  const asked: RequestInit[] = []
  const fetch = (async (_url: string, request: RequestInit) => {
    asked.push(request)
    return new Response(body, { ...init, headers: { 'content-type': type } })
  }) as unknown as typeof globalThis.fetch
  return { fetch, asked }
}

describe('fetchImage', () => {
  it('fetches an image', async () => {
    const { fetch, asked } = answer(new Uint8Array([137, 80, 78, 71]), 'image/png')
    const image = await fetchImage('https://example.com/a.png', fetch)
    expect(image.mediaType).toBe('image/png')
    expect([...image.data]).toEqual([137, 80, 78, 71])
    // No cookies or credentials of yours go with it.
    expect(asked[0]!.credentials).toBeUndefined()
    expect(new Headers(asked[0]!.headers).get('cookie')).toBeNull()
  })

  it('refuses what isn’t an image', async () => {
    await expect(fetchImage('https://example.com/a.png', answer('<html>', 'text/html').fetch)).rejects.toThrow(
      'example.com sent a text/html file, not an image.',
    )
    await expect(fetchImage('https://example.com/a', answer('x', '').fetch)).rejects.toThrow('not an image')
  })

  it('refuses one over 10 MB', async () => {
    const big = answer(new Uint8Array(10 * 1024 * 1024 + 1), 'image/jpeg')
    await expect(fetchImage('https://example.com/big.jpg', big.fetch)).rejects.toThrow('over 10 MB')
  })

  it('only fetches web addresses', async () => {
    await expect(fetchImage('file:///etc/passwd', answer('x', 'image/png').fetch)).rejects.toThrow(
      'isn’t a web address',
    )
  })

  it('says what the site answered', async () => {
    const missing = answer('', 'image/png', { status: 404, statusText: 'Not Found' })
    await expect(fetchImage('https://example.com/gone.png', missing.fetch)).rejects.toThrow(
      'example.com said 404 Not Found.',
    )
  })
})
