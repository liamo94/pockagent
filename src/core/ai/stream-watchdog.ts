import { AsyncLocalStorage } from 'node:async_hooks'
import diagnostics from 'node:diagnostics_channel'
import { KnownError } from './errors'

/**
 * The stream watchdog: a reply whose connection goes quiet is given up on, rather than left
 * "replying" for minutes. A connection can die without either side hearing it close (a Wi-Fi
 * change, a laptop lid, a proxy that drops it): nothing more arrives, and nothing says so. Until
 * this, the only thing that ended it was undici's 300 s timeouts, followed by a confusing error.
 *
 * Silence isn't the same as no words, though. A model that thinks without showing it sends no
 * words for a long time, and some providers keep the connection busy meanwhile so nothing between
 * cuts it: Anthropic sends `ping` events, OpenRouter SSE comments. The AI SDK shows none of these
 * as stream parts, so the watchdog counts bytes: undici's diagnostics channels, which Node's fetch
 * (and so every provider) reports to, say when a request's answer starts and each piece of its
 * body arrives. Stream parts count too, for a model that isn't fetched (tests). Only a connection
 * that sends nothing at all is quiet. See docs/concepts/streaming.md.
 */

/**
 * How long a reply may go with nothing arriving: before the model's first words, thinking or tool
 * input (`first`), and after them (`between`). Bytes reset either; only content moves on to `between`.
 */
export interface SilenceLimits {
  first: number
  between: number
}

/** undici's headers and body timeouts, which end a silent wait anyway. */
export const UNDICI_TIMEOUT = 300_000

/**
 * For a gap nobody has shown a provider fills: just under undici's, so nothing that works today is
 * cut off, and the silence ends with a clearer message.
 */
export const UNPROVEN = 290_000

/**
 * For a gap the provider is documented to fill with keep-alives, and seen to in this SDK
 * (`keepsAlive`), once the model has begun writing: by then the request is past the queue and the
 * reading of the prompt, which can be silent however the stream started (see DECISIONS.md).
 */
export const KEPT_ALIVE = 120_000

/**
 * Which limits a provider's replies get. A provider on the internet: `UNPROVEN` until the model
 * begins writing (its 200 can come before the request is even queued, and nobody documents
 * keep-alives through the queue and the prompt's reading), then `KEPT_ALIVE` for one that keeps the
 * stream busy. A local app (Ollama, LM Studio) sends nothing while it loads a model or
 * reads a long prompt, which can take minutes on a slow Mac, and is on this Mac or your network,
 * where a connection rarely dies quietly: none. Nor a harness (Claude Code, Codex) or the on-device
 * model: their replies go quiet while their tools run, and they have no connection of ours to watch.
 */
export function silenceFor(provider: { auth: 'api-key' | 'local' | 'cli'; keepsAlive?: true }): SilenceLimits | null {
  if (provider.auth !== 'api-key') return null
  return { first: UNPROVEN, between: provider.keepsAlive ? KEPT_ALIVE : UNPROVEN }
}

/** How long a call and its retry after a silence may take together: just under undici's timeout. */
export const SILENCE_BUDGET = UNDICI_TIMEOUT - 1000

/** The least a retry after a silence is worth starting with: less, and it gives up on a healthy reply. */
export const LEAST_RETRY = 60_000

/**
 * The limits for a retry after a silence that starts `elapsed` ms after the first try began: no
 * longer than what's left of `SILENCE_BUDGET`, so a retry that never answers still ends sooner
 * than undici would have ended the first try. (The first try may have been cut at 120 s once the
 * model had begun, unseen, with tool input or a signature; the retry starts again at `first`.)
 * null when less than `LEAST_RETRY` is left: then the first try's error stands.
 */
export function retryLimits(limits: SilenceLimits, elapsed: number): SilenceLimits | null {
  const left = SILENCE_BUDGET - elapsed
  if (left < LEAST_RETRY) return null
  return { first: Math.min(limits.first, left), between: Math.min(limits.between, left) }
}

/** "2 minutes", "4 min 50 s", "3 s". */
const duration = (ms: number): string => {
  const minutes = Math.floor(ms / 60_000)
  const seconds = Math.round((ms % 60_000) / 1000)
  if (!minutes) return `${seconds} s`
  if (!seconds) return `${minutes} minute${minutes === 1 ? '' : 's'}`
  return `${minutes} min ${seconds} s`
}

/**
 * The reply went quiet for too long: a dropped connection (`dropped`). A reply that had said
 * something keeps what it said.
 */
export class SilenceError extends KnownError {
  /**
   * Whether trying again is worth it: only when two quiet tries would still end sooner than
   * undici's timeout did before the watchdog.
   */
  readonly retries: boolean

  constructor(
    /** Whether the model had begun its reply (words, thinking, tool input) before it went quiet. */
    readonly begun: boolean,
    ms: number,
  ) {
    super(
      'dropped',
      begun
        ? `The provider stopped sending for ${duration(ms)}, so the connection was probably lost. Retry to get the whole reply.`
        : `Nothing came back from the provider for ${duration(ms)}. Check your connection and retry.`,
    )
    this.name = 'SilenceError'
    this.retries = 2 * ms + 1000 < UNDICI_TIMEOUT
  }
}

/**
 * While a request is still being sent, the watchdog looks again this often (or a quarter of the
 * limit, if that's shorter) rather than giving up, so its wait starts within a second of the end.
 */
const UPLOAD_CHECK = 1000

/** The socket a request is sent on, as far as the watchdog cares: whether it has bytes left to send. */
interface Sending {
  writableLength: number
  destroyed: boolean
}

/** The watchdog of the call whose request this is, from undici's request objects. */
const byRequest = new WeakMap<object, Watchdog>()
const current = new AsyncLocalStorage<Watchdog>()
let listening = false

/**
 * Listens to undici, which Node's fetch reports to (as latency.ts does): a request made inside
 * Watchdog.run belongs to that watchdog. Its headers and every chunk of its body count as something
 * arriving, and the socket it's sent on says whether its upload is still going.
 */
function listen(): void {
  if (listening) return
  listening = true
  diagnostics.subscribe('undici:request:create', (message) => {
    const watchdog = current.getStore()
    if (watchdog) byRequest.set((message as { request: object }).request, watchdog)
  })
  diagnostics.subscribe('undici:client:sendHeaders', (message) => {
    const { request, socket } = message as { request: object; socket?: Sending }
    if (socket) byRequest.get(request)?.sendsOn(socket)
  })
  const arrived = (message: unknown): void => byRequest.get((message as { request: object }).request)?.heard()
  diagnostics.subscribe('undici:request:headers', arrived)
  diagnostics.subscribe('undici:request:bodyChunkReceived', arrived)
}

/**
 * Watches one model call. Call `heard` whenever something arrives; once nothing has for the limit,
 * `signal` aborts and `error` says why. Started when made, so the wait for the first answer counts,
 * but never while the request is still being sent: a big one (a PDF, every turn) can take minutes
 * on a slow connection, and nothing can come back before it's all there.
 */
export class Watchdog {
  private readonly controller = new AbortController()
  private last = Date.now()
  private begun = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private readonly sockets = new Set<Sending>()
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
   * Something arrived: a byte, a keep-alive, a part. Only the time is noted: the timer, set for the
   * whole limit, checks it when it goes off, rather than being set again for every part.
   */
  heard(): void {
    this.last = Date.now()
  }

  /**
   * The model has begun its reply: its first words, thinking or tool input. Headers aren't enough:
   * a provider can answer 200 before it has even queued the request, let alone read it.
   */
  began(): void {
    this.heard()
    if (this.begun) return
    this.begun = true
    // From now on the limit is `between`, which may be the shorter.
    if (this.timer && this.limits.between < this.limits.first) {
      clearTimeout(this.timer)
      this.arm(this.limits.between)
    }
  }

  /** One of its requests is being sent on `socket`. */
  sendsOn(socket: Sending): void {
    this.sockets.add(socket)
    // Look soon, so an upload that ends before the limit is seen going on.
    if (!this.timer) return
    clearTimeout(this.timer)
    this.arm(this.poll())
  }

  /** The call is over, one way or another. */
  stop(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    this.sockets.clear()
  }

  private poll(): number {
    return Math.min(UPLOAD_CHECK, (this.begun ? this.limits.between : this.limits.first) / 4)
  }

  private arm(ms: number): void {
    this.timer = setTimeout(() => this.check(), ms)
  }

  /**
   * Whether a request still has bytes waiting to go. Node holds the body until the system takes it
   * all, so this is true until only the system's send buffer (a few MB at most) is left to go.
   */
  private uploading(): boolean {
    return [...this.sockets].some((socket) => !socket.destroyed && socket.writableLength > 0)
  }

  private check(): void {
    const limit = this.begun ? this.limits.between : this.limits.first
    // Still sending: the wait for an answer starts once it's sent.
    if (this.uploading()) {
      this.last = Date.now()
      return this.arm(this.poll())
    }
    const quiet = Date.now() - this.last
    if (quiet < limit) return this.arm(limit - quiet)
    this.timer = undefined
    this.error = new SilenceError(this.begun, limit)
    this.controller.abort(this.error)
  }
}
