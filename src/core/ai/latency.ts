import { AsyncLocalStorage } from 'node:async_hooks'
import diagnostics from 'node:diagnostics_channel'
import { Agent, setGlobalDispatcher } from 'undici'
import type { ConnectionTiming } from '@shared/types'

/**
 * Latency: what the wait for a reply's first words is made of, and the part we can take out
 * (12.15). Before the model starts, the request needs a connection: a DNS lookup, a TCP handshake
 * and a TLS one, 50 to 300 ms to a provider. Then the provider queues it, reads the prompt
 * (prefill) and, for a model that thinks, thinks. Only the connection is ours to save, by opening
 * it before you ask and keeping it open between requests. See docs/concepts/latency.md.
 */

/** How long an idle connection to a provider stays open. Node's fetch closes one after 4 s. */
export const KEEP_ALIVE_MS = 60_000

/** A connection used this recently is still open, so warming it again would do nothing. */
const STILL_OPEN_MS = 50_000

/**
 * Keeps connections open for KEEP_ALIVE_MS once a request is done, for every request main makes
 * with fetch, the AI SDK's included: Node's fetch goes through undici's global dispatcher. A
 * server that says it keeps them for less still wins.
 */
export function keepConnectionsOpen(): void {
  setGlobalDispatcher(new Agent({ keepAliveTimeout: KEEP_ALIVE_MS, keepAliveMaxTimeout: KEEP_ALIVE_MS }))
}

/** When each origin (`https://api.anthropic.com`) last had a request answered. */
const lastUsed = new Map<string, number>()

/** A request being timed, in ms from when it started. */
interface Timing {
  startedAt: number
  result: ConnectionTiming
  connectingFrom?: number
}

const timed = new AsyncLocalStorage<Timing>()
/** undici's request objects, to the timing of the call that made them. */
const byRequest = new WeakMap<object, Timing>()

let watching = false

/**
 * Listens to undici's diagnostics channels, which Node's fetch reports to: when a request is made,
 * a connection opened, the request sent and its answer begun. A request made inside
 * timeConnection gets its timing; any request marks its origin as used.
 */
function watch(): void {
  if (watching) return
  watching = true
  const since = (timing: Timing): number => Math.round(performance.now() - timing.startedAt)
  diagnostics.subscribe('undici:request:create', (message) => {
    const { request } = message as { request: { origin: string } }
    lastUsed.set(request.origin, Date.now())
    const timing = timed.getStore()
    if (!timing) return
    byRequest.set(request, timing)
    // A retry starts again: the last attempt is the one that answered.
    timing.result.connecting = null
    delete timing.result.sent
    delete timing.result.answered
    delete timing.connectingFrom
  })
  // Connecting happens inside the request that needed it, so it's in that call's context. None
  // means an open connection was used: `connecting` stays null.
  diagnostics.subscribe('undici:client:beforeConnect', () => {
    const timing = timed.getStore()
    if (timing) timing.connectingFrom = since(timing)
  })
  diagnostics.subscribe('undici:client:connected', () => {
    const timing = timed.getStore()
    if (timing?.connectingFrom !== undefined) timing.result.connecting = since(timing) - timing.connectingFrom
  })
  diagnostics.subscribe('undici:client:sendHeaders', (message) => {
    const timing = byRequest.get((message as { request: object }).request)
    if (timing) timing.result.sent = since(timing)
  })
  diagnostics.subscribe('undici:request:headers', (message) => {
    const { request } = message as { request: { origin: string } }
    lastUsed.set(request.origin, Date.now())
    const timing = byRequest.get(request)
    if (timing) timing.result.answered = since(timing)
  })
}

/**
 * Runs `call`, filling in `result` as its request connects, is sent and is answered: the
 * inspector's breakdown of the first words (core/ai/recorder.ts).
 */
export async function timeConnection<T>(result: ConnectionTiming, call: () => PromiseLike<T>): Promise<T> {
  watch()
  return timed.run({ startedAt: performance.now(), result }, call)
}

/**
 * Opens a connection to a provider before you ask, so the request needn't (12.15): a GET with no
 * key and no body, whose small error is read and thrown away, which leaves the connection open
 * for the next request. `url` is one of the provider's own (its definition's `warmUrl`); a path
 * the server answers by closing the connection would do nothing. Skipped when the origin was used
 * in the last STILL_OPEN_MS, since its connection is still there. Never throws.
 */
export async function warmConnection(url: string, fetch: typeof globalThis.fetch = globalThis.fetch): Promise<void> {
  watch()
  const origin = new URL(url).origin
  const used = lastUsed.get(origin)
  if (used !== undefined && Date.now() - used < STILL_OPEN_MS) return
  // Marked now, so a second call while this one is on its way doesn't open another.
  lastUsed.set(origin, Date.now())
  try {
    const response = await fetch(url, { headers: { accept: 'application/json' } })
    await response.arrayBuffer()
  } catch {
    // Offline, or Local only: nothing to warm.
    lastUsed.delete(origin)
  }
}
