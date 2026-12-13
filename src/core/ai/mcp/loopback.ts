import { createServer } from 'node:http'

/**
 * Where a browser sign-in comes back to (9.7): a small web server on this Mac, at
 * `http://127.0.0.1:<port>/callback`, for the minute it takes to sign in. The sign-in page sends
 * the browser there with a one-time code, which pockagent trades for a token. This is how native
 * apps sign in with OAuth (RFC 8252): nothing on the internet can reach 127.0.0.1.
 */

export interface Loopback {
  redirectUri: string
  /** Resolves to the code and state the browser brought back, or rejects with the sign-in's error. */
  result: Promise<{ code: string; state: string }>
  close(): void
}

/**
 * Listens on `port` (a past sign-in's, so its registration still fits) or any free one. With
 * `expected`, a visit that brings another `state` isn't this sign-in (another page, an old tab):
 * it's turned away, and the wait goes on.
 */
export async function listenForCallback(port = 0, serverName = 'the server', expected?: string): Promise<Loopback> {
  let settle: { resolve: (r: { code: string; state: string }) => void; reject: (e: Error) => void } | null = null
  const result = new Promise<{ code: string; state: string }>((resolve, reject) => (settle = { resolve, reject }))
  // Nothing should wait on it if nobody asks; a rejection unseen is not an error.
  result.catch(() => {})
  const page = (title: string, text: string): string =>
    `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:15px -apple-system,sans-serif;margin:4em auto;max-width:28em;color:#333"><h2>${title}</h2><p>${text}</p></body>`
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname !== '/callback') return void res.writeHead(404).end()
    const code = url.searchParams.get('code')
    const state = url.searchParams.get('state') ?? ''
    const error = url.searchParams.get('error')
    if (expected !== undefined && state !== expected) {
      res.writeHead(400, { 'content-type': 'text/html; charset=utf-8' })
      return void res.end(page('Not this sign-in', 'This link isn’t from the sign-in pockagent is waiting for.'))
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    if (code) {
      res.end(
        page(
          'Signed in',
          `You’re signed in to ${escape(serverName)}. You can close this tab and go back to pockagent.`,
        ),
      )
      settle?.resolve({ code, state })
    } else {
      const why = url.searchParams.get('error_description') ?? error ?? 'No code came back.'
      res.end(page('Not signed in', escape(why)))
      settle?.reject(new Error(`The sign-in didn’t finish: ${why}`))
    }
  })
  const listen = (at: number): Promise<number> =>
    new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(at, '127.0.0.1', () => {
        server.off('error', reject)
        resolve((server.address() as { port: number }).port)
      })
    })
  // The port a registration was made for may be taken now: then any port, and a new registration.
  const bound = await listen(port).catch(() => listen(0))
  return {
    redirectUri: `http://127.0.0.1:${bound}/callback`,
    result,
    close: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}

const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
