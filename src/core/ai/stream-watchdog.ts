import { AsyncLocalStorage } from 'node:async_hooks'
import diagnostics from 'node:diagnostics_channel'
import { KnownError } from './errors'

/**
 * The stream watchdog: a reply whose connection goes quiet is given up on, rather than left
 * "replying" for minutes. A connection can die without either side hearing it close (a Wi-Fi
 * change, a laptop lid, a proxy that drops it): nothing more arrives, and nothing says so. Until
 * this, the only thing that ended it was undici's 300 s body timeout, followed by a confusing error.
 *
 * Silence isn't the same as no words, though. A model that thinks without showing it sends no
 * words for a long time, and the providers keep the connection busy meanwhile so nothing between
 * cuts it: Anthropic sends `ping` events (and empty thinking deltas when the thinking is hidden),
 * OpenAI a `keepalive` event every 30 s, OpenRouter SSE comments (`: OPENROUTER PROCESSING`). So
 * the watchdog counts anything at all that arrives: every stream part, keep-alive events included
 * (the AI SDK's raw chunks), and every byte of the response (undici's diagnostics channels, which
 * see SSE comments the SDK's parser drops). Only a connection that sends nothing at all is quiet.
 * See docs/concepts/streaming.md.
 */

/** How long a reply may go with nothing arriving, before anything has (`first`) and after (`between`). */
export interface SilenceLimits {
  first: number
  between: number
}

/**
 * For a provider on the internet. Both stay under undici's 300 s, which would end the wait anyway,
 * and are four times the longest healthy silence found: Gemini and xAI reasoning models, which send
 * nothing before their first words, have been seen taking 16 to 34 s to start (see DECISIONS.md).
 */
export const CLOUD_SILENCE: SilenceLimits = { first: 120_000, between: 120_000 }

/**
 * Which limits a provider's replies get, by how it's reached. A local app (Ollama, LM Studio) sends
 * nothing while it loads a model or reads a long prompt, which can take minutes on a slow Mac, and
 * is on this Mac or your network, where a connection rarely dies quietly: none. Nor a harness
 * (Claude Code, Codex) or the on-device model: their replies go quiet while their tools run, and
 * they have no connection of ours to watch.
 */
export function silenceFor(auth: 'api-key' | 'local' | 'cli'): SilenceLimits | null {
  return auth === 'api-key' ? CLOUD_SILENCE : null
}

/**
 * The reply went quiet for too long: a dropped connection (`dropped`), so a reply that had said
 * nothing yet is tried again, and one that had keeps what it said.
 */
export class SilenceError extends KnownError {
  constructor(
    /** Whether anything had arrived before it went quiet. */
    readonly heardBefore: boolean,
    ms: number,
  ) {
    const wait = ms % 60_000 === 0 ? `${ms / 60_000} minute${ms === 60_000 ? '' : 's'}` : `${Math.round(ms / 1000)} s`
    super(
      'dropped',
      heardBefore
        ? `The provider stopped sending for ${wait}, so the connection was probably lost. Retry to get the whole reply.`
        : `Nothing came back from the provider for ${wait}. Check your connection and retry.`,
    )
    this.name = 'SilenceError'
  }
}

/** The watchdog of the call whose request this is, from undici's request objects. */
const byRequest = new WeakMap<object, Watchdog>()
const current = new AsyncLocalStorage<Watchdog>()
let listening = false

/**
 * Listens to undici, which Node's fetch reports to (as latency.ts does): a request made inside
 * Watchdog.run belongs to that watchdog, and its headers and every chunk of its body count as
 * something arriving.
 */
function listen(): void {
  if (listening) return
  listening = true
  diagnostics.subscribe('undici:request:create', (message) => {
    const watchdog = current.getStore()
    if (watchdog) byRequest.set((message as { request: object }).request, watchdog)
  })
  const arrived = (message: unknown): void => byRequest.get((message as { request: object }).request)?.heard()
  diagnostics.subscribe('undici:request:headers', arrived)
  diagnostics.subscribe('undici:request:bodyChunkReceived', arrived)
}

/**
 * Watches one model call. Call `heard` whenever something arrives; once nothing has for the limit,
 * `signal` aborts and `error` says why. Started when made, so the wait for the first answer counts.
 */
export class Watchdog {
  private readonly controller = new AbortController()
  private last = Date.now()
  private anything = false
  private timer: ReturnType<typeof setTimeout> | undefined
  /** Why it gave up, once it has. */
  error: SilenceError | null = null

  constructor(private readonly limits: SilenceLimits) {
    listen()
    this.arm(limits.first)
  }

  /** Aborts once the reply has gone quiet for too long. */
  get signal(): AbortSignal {
    return this.controller.signal
  }

  /** Runs `call` so the requests it makes count what they receive. */
  run<T>(call: () => T): T {
    return current.run(this, call)
  }

  /**
   * Something arrived. Only the time is noted: the timer, set for the whole limit, checks it when
   * it goes off, rather than being set again for every part of a fast reply.
   */
  heard(): void {
    this.last = Date.now()
    if (this.anything) return
    this.anything = true
    // The first thing to arrive: from now on the limit is `between`, which may be the shorter.
    if (this.timer && this.limits.between < this.limits.first) {
      clearTimeout(this.timer)
      this.arm(this.limits.between)
    }
  }

  /** The call is over, one way or another. */
  stop(): void {
    clearTimeout(this.timer)
    this.timer = undefined
  }

  private arm(ms: number): void {
    this.timer = setTimeout(() => this.check(), ms)
  }

  private check(): void {
    const limit = this.anything ? this.limits.between : this.limits.first
    const quiet = Date.now() - this.last
    if (quiet < limit) return this.arm(limit - quiet)
    this.timer = undefined
    this.error = new SilenceError(this.anything, limit)
    this.controller.abort(this.error)
  }
}
