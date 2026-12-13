import type { McpTransportKind } from '@shared/mcp'
import type { JsonRpcMessage, Transport } from './client'

/**
 * Talking to an MCP server on the web (9.7). The current way is **Streamable HTTP**: each message
 * we send is a POST to the server's one address; the answer to a request comes back as JSON, or as
 * a short stream of server-sent events (SSE) that ends with it. The server can give us a session
 * ID (`Mcp-Session-Id`) to send with every request after.
 *
 * Older servers speak the **HTTP+SSE** transport (protocol 2024-11-05): we open one long event
 * stream with a GET, the server's first event says where to POST messages, and every answer comes
 * back on that stream. When a server refuses our first POST, we try that, as the spec suggests.
 *
 * A server that wants a sign-in answers 401; `auth` gets a token (oauth.ts). See docs/concepts/mcp.md.
 */

/** The JSON-RPC error code for "you need to sign in", ours: the server said 401 and no token worked. */
export const NEEDS_SIGN_IN = -32_001

/** A server-side failure that isn't a JSON-RPC error: no answer, a status, a closed stream. */
const HTTP_ERROR = -32_000

/** Tokens for a server that asks for a sign-in: OAuth's (oauth.ts). */
export interface HttpAuth {
  /** The token to send, if you're signed in. */
  token(): Promise<string | null>
  /**
   * The server refused the token (401, with its `WWW-Authenticate` challenge): a new one, from the
   * refresh token, or null when you have to sign in again.
   */
  renew(challenge: string | null): Promise<string | null>
}

/** The server said 401, and there's no token it takes. */
export class SignInNeeded extends Error {
  constructor(readonly challenge: string | null) {
    super('It needs you to sign in.')
  }
}

export interface HttpOptions {
  url: string
  /** Sent with every request: API keys and the like (Settings). */
  headers: Record<string, string>
  auth?: HttpAuth
  fetch?: typeof globalThis.fetch
}

/** The HTTP transport, which also says which of the two ways it's using, once it knows. */
export interface HttpTransport extends Transport {
  kind(): McpTransportKind | null
}

export function httpTransport({ url, headers, auth, fetch = globalThis.fetch }: HttpOptions): HttpTransport {
  const messages = new Set<(message: JsonRpcMessage) => void>()
  const closes = new Set<(reason: string) => void>()
  let mode: 'streamable-http' | 'sse' | null = null
  let sessionId: string | null = null
  let protocolVersion: string | null = null
  let closed: string | null = null
  /** Each request's POST, by its ID, to abort when it's cancelled. */
  const inflight = new Map<number | string, AbortController>()
  const everything = new AbortController()
  /** The older transport's address to POST to, once its stream says. */
  let endpoint: Promise<string> | null = null
  const origin = new URL(url).origin

  const deliver = (message: JsonRpcMessage): void => {
    // The answer to initialize carries the version we agreed on, which later requests say.
    const result = message.result as { protocolVersion?: unknown } | undefined
    if (typeof result?.protocolVersion === 'string') protocolVersion = result.protocolVersion
    for (const listener of messages) listener(message)
  }
  const end = (reason: string): void => {
    if (closed) return
    closed = reason
    everything.abort()
    for (const listener of closes) listener(reason)
  }

  /** One HTTP request with the headers every one carries, and a token, renewed once on a 401. */
  const request = async (
    method: string,
    to: string,
    init: { body?: string; accept: string; signal?: AbortSignal },
  ): Promise<Response> => {
    const send = async (token: string | null): Promise<Response> => {
      // Redirects are followed by hand, and only on the server's own address: its headers and token
      // are for it alone, and local-only mode's check sees only the first address.
      let at = to
      for (let hops = 0; ; hops++) {
        const response = await fetch(at, {
          method,
          headers: {
            ...headers,
            accept: init.accept,
            ...(init.body !== undefined && { 'content-type': 'application/json' }),
            ...(token && { authorization: `Bearer ${token}` }),
            ...(sessionId && { 'mcp-session-id': sessionId }),
            ...(protocolVersion && { 'mcp-protocol-version': protocolVersion }),
          },
          ...(init.body !== undefined && { body: init.body }),
          redirect: 'manual',
          signal: init.signal ? AbortSignal.any([init.signal, everything.signal]) : everything.signal,
        })
        const location = response.headers.get('location')
        if (response.status < 300 || response.status > 399 || !location) return response
        const next = new URL(location, at)
        if (next.origin !== origin) {
          throw new Error(
            `The server sent pockagent on to ${next.host}, which it doesn’t follow: its headers are for ${new URL(url).host} only.`,
          )
        }
        if (hops >= 4) throw new Error('The server kept redirecting.')
        at = next.href
      }
    }
    let response = await send((await auth?.token()) ?? null)
    if (response.status !== 401) return response
    const challenge = response.headers.get('www-authenticate')
    // A 401 that doesn't ask for a bearer token is a key it didn't take, which signing in won't fix.
    const wantsSignIn = challenge ? /\bbearer\b/i.test(challenge) : Object.keys(headers).length === 0
    if (!wantsSignIn) throw new Error('The server said 401 Unauthorized: check the key in its headers, in Settings.')
    const renewed = (await auth?.renew(challenge)) ?? null
    if (renewed) response = await send(renewed)
    if (response.status === 401) throw new SignInNeeded(response.headers.get('www-authenticate') ?? challenge)
    return response
  }

  /** What a failed response says: its status and the start of its body. */
  const failure = async (response: Response): Promise<Error> => {
    const text = (await response.text().catch(() => '')).trim().slice(0, 300)
    return new Error(
      `The server said ${response.status}${response.statusText ? ` ${response.statusText}` : ''}${text ? `: ${text}` : ''}`,
    )
  }

  /** Reads JSON messages out of a JSON body (one, or a batch) or an event stream, with the IDs answered. */
  const readBody = async (response: Response): Promise<Set<unknown>> => {
    const answered = new Set<unknown>()
    const type = response.headers.get('content-type') ?? ''
    if (type.includes('text/event-stream')) {
      for await (const event of readEvents(response.body!)) {
        if (event.event === 'message' && event.data) deliverText(event.data, answered)
      }
    } else if (type.includes('application/json')) {
      deliverText(await response.text(), answered)
    }
    return answered
  }
  const deliverText = (text: string, answered?: Set<unknown>): void => {
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      return
    }
    for (const message of (Array.isArray(parsed) ? parsed : [parsed]) as JsonRpcMessage[]) {
      if (message.id !== undefined && !message.method) answered?.add(message.id)
      deliver(message)
    }
  }

  /** The older transport: opens its event stream, and resolves to where to POST once it says. */
  const openEventStream = (): Promise<string> =>
    new Promise((resolve, reject) => {
      void (async () => {
        try {
          const response = await request('GET', url, { accept: 'text/event-stream' })
          if (!response.ok) throw await failure(response)
          for await (const event of readEvents(response.body!)) {
            if (event.event === 'endpoint') {
              // Where to POST must be the server itself, or its headers and token would go elsewhere.
              const to = new URL(event.data.trim(), url)
              if (to.origin !== origin)
                throw new Error(`The server said to send messages to ${to.host}, another address.`)
              resolve(to.href)
            } else if (event.event === 'message' && event.data) deliverText(event.data)
          }
          end('The server closed its event stream.')
        } catch (error) {
          reject(error as Error)
          end(closed ?? (error as Error).message)
        }
      })()
    })

  const post = async (message: JsonRpcMessage, signal?: AbortSignal): Promise<void> => {
    const body = JSON.stringify(message)
    if (mode === 'sse') {
      const response = await request('POST', await endpoint!, { body, accept: 'application/json', signal })
      if (!response.ok) throw await failure(response)
      return
    }
    const response = await request('POST', url, { body, accept: 'application/json, text/event-stream', signal })
    if (mode === null && message.method === 'initialize') {
      // An older server doesn't take a POST here: try its event stream instead.
      if ([400, 404, 405].includes(response.status)) {
        mode = 'sse'
        endpoint = openEventStream()
        return post(message, signal)
      }
      if (response.ok) mode = 'streamable-http'
    }
    if (response.status === 404 && sessionId) return end('The server ended the session.')
    if (!response.ok) throw await failure(response)
    sessionId = response.headers.get('mcp-session-id') ?? sessionId
    if (response.status === 202) return
    const answered = await readBody(response)
    // A stream that ended before its answer (the connection dropped): the request would wait forever.
    if (message.id !== undefined && message.method && !answered.has(message.id)) {
      throw new Error('The server stopped answering before it finished.')
    }
  }

  return {
    kind: () => mode,
    send(message) {
      if (closed) return
      // Cancelling a request stops its POST too.
      if (message.method === 'notifications/cancelled') {
        const id = (message.params as { requestId?: number | string } | undefined)?.requestId
        if (id !== undefined) inflight.get(id)?.abort()
      }
      const isRequest = message.id !== undefined && message.method !== undefined
      const controller = new AbortController()
      if (isRequest) inflight.set(message.id!, controller)
      void post(message, controller.signal)
        .catch((error: Error) => {
          // A request that failed gets an answer that says so, so it doesn't wait forever.
          if (!isRequest || controller.signal.aborted || closed) return
          deliver({
            jsonrpc: '2.0',
            id: message.id,
            error: {
              code: error instanceof SignInNeeded ? NEEDS_SIGN_IN : HTTP_ERROR,
              message: error instanceof SignInNeeded ? error.message : `${error.message}`,
            },
          })
        })
        .finally(() => {
          if (isRequest) inflight.delete(message.id!)
        })
    },
    onMessage: (listener) => void messages.add(listener),
    onClose: (listener) => void closes.add(listener),
    close: async () => {
      if (closed) return
      // Ending the session is polite; the server forgets it either way.
      if (mode === 'streamable-http' && sessionId) {
        await request('DELETE', url, { accept: 'application/json', signal: AbortSignal.timeout(2000) }).catch(() => {})
      }
      end('Closed.')
    },
  }
}

/** One server-sent event. */
export interface ServerEvent {
  event: string
  data: string
}

/**
 * Reads server-sent events from a stream: lines of `event:` and `data:`, each event ending at a
 * blank line. An event without a name is a `message`.
 */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<ServerEvent> {
  const decoder = new TextDecoder()
  let buffered = ''
  let event = ''
  let data: string[] = []
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    buffered += decoder.decode(chunk, { stream: true })
    let newline: number
    while ((newline = buffered.search(/\r\n|\n|\r/)) >= 0) {
      const line = buffered.slice(0, newline)
      buffered = buffered.slice(newline + (buffered.startsWith('\r\n', newline) ? 2 : 1))
      if (line === '') {
        if (data.length > 0) yield { event: event || 'message', data: data.join('\n') }
        event = ''
        data = []
      } else if (!line.startsWith(':')) {
        const colon = line.indexOf(':')
        const field = colon < 0 ? line : line.slice(0, colon)
        const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '')
        if (field === 'event') event = value
        else if (field === 'data') data.push(value)
      }
    }
  }
}
