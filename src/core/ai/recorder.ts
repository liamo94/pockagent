import { randomUUID } from 'node:crypto'
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Middleware,
  LanguageModelV4StreamPart,
  TranscriptionModelV4,
  TranscriptionModelV4CallOptions,
} from '@ai-sdk/provider'
import { wrapLanguageModel } from 'ai'
import type { ModelPrice, ModelRef, RecordedRequest, RequestLabel, RequestSummary } from '@shared/types'
import type { CacheDiagnoser } from './cache-diagnosis'
import { estimateRequest } from './context/estimate-tokens'
import { timeConnection } from './latency'
import { repeats } from './prompt-caching'
import { fromProviderUsage, withPrice } from './usage'

/**
 * Recording requests: every model call keeps exactly what was sent and what came back, so you can
 * see a request for what it is rather than the chat on screen. It's AI SDK middleware: a wrapper
 * around a model that sees each call on its way in and each part of the reply on its way out,
 * without the code making the call knowing. Off unless you turn it on (dev builds start with it
 * on), and only in memory: the last few requests, gone when you quit or turn it off.
 * See docs/concepts/requests.md.
 */

/** How many requests are kept. A long chat sends its whole history every time, so this is plenty. */
const KEEP = 50

/** Strings longer than this that look like base64 are an image or file, and are left out. */
const LONG_BASE64 = 500

export class RequestRecorder {
  private requests: RecordedRequest[] = []

  constructor(
    private enabled: boolean,
    /** Called whenever a request is added or grows, e.g. to tell the inspector. */
    private onChange: () => void = () => {},
  ) {}

  get on(): boolean {
    return this.enabled
  }

  /** Turning it off forgets everything recorded so far. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled
    if (!enabled && this.requests.length > 0) {
      this.requests = []
      this.onChange()
    }
  }

  /** What's been recorded, oldest first. A request still streaming is in here, filling in. */
  list(): RecordedRequest[] {
    return this.requests
  }

  /**
   * The list without what each request sent and got back, which is the whole chat every time:
   * small enough to send to the inspector every time something changes.
   */
  summaries(): RequestSummary[] {
    return this.requests.map(({ id, label, model, startedAt, estimate, duration, usage, error }) => ({
      id,
      label,
      model,
      startedAt,
      ...(estimate !== undefined ? { estimate } : {}),
      ...(duration !== undefined ? { duration } : {}),
      ...(usage ? { usage } : {}),
      ...(error ? { error } : {}),
    }))
  }

  /** One request in full, or null once it's no longer kept. */
  get(id: string): RecordedRequest | null {
    return this.requests.find((r) => r.id === id) ?? null
  }

  /**
   * The provider's id for the last reply in a chat on this model, for cache diagnostics to compare
   * the next request with. Null when none was recorded with one. A replay is left out: it changes
   * the request on purpose, and the chat's next reply follows the reply before it. So is a request
   * that failed before the provider gave it an id, which nothing can be compared with.
   */
  lastMessageId(chatId: string, model: ModelRef): string | null {
    const last = this.requests.findLast(
      (r) =>
        r.label.chatId === chatId &&
        r.label.kind !== 'replay' &&
        repeats(r.label) &&
        r.messageId !== undefined &&
        r.model.providerId === model.providerId &&
        r.model.modelId === model.modelId,
    )
    return last?.messageId ?? null
  }

  /**
   * The model, recording each call made through it. Unchanged while recording is off, and a call
   * made after it's turned off (a later step of the same reply) isn't kept. A `diagnoser` says,
   * call by call, why each missed the cache.
   */
  wrap(model: LanguageModelV4, info: RecordingInfo): LanguageModelV4 {
    if (!this.enabled) return model
    return wrapLanguageModel({ model, middleware: this.middleware(info) })
  }

  /**
   * A transcription model, recording each call: what it was sent (the audio's size, not its bytes)
   * and the transcript it sent back. The AI SDK has no middleware for these, so it's wrapped by
   * hand. `seconds` is how long the audio is, when the UI could tell, for its price.
   */
  wrapTranscription(
    model: TranscriptionModelV4,
    info: { ref: ModelRef; label: RequestLabel; price?: ModelPrice; seconds?: number | null },
  ): TranscriptionModelV4 {
    if (!this.enabled) return model
    return {
      specificationVersion: model.specificationVersion,
      provider: model.provider,
      modelId: model.modelId,
      doGenerate: async (options) => {
        if (!this.enabled) return model.doGenerate(options)
        const call: Partial<TranscriptionModelV4CallOptions> = { ...options }
        delete call.abortSignal
        delete call.headers
        const request = this.track({
          id: randomUUID(),
          label: info.label,
          model: info.ref,
          startedAt: Date.now(),
          call: withoutFiles(call),
          events: [],
        })
        try {
          const result = await model.doGenerate(options)
          request.body = withoutFiles(result.request?.body)
          const { text, segments, language, durationInSeconds, warnings } = result
          const part = { type: 'result', text, segments, language, durationInSeconds, warnings }
          request.events.push({ at: Date.now() - request.startedAt, part: withoutFiles(part) })
          const audioSeconds = info.seconds ?? durationInSeconds
          request.usage = {
            inputTokens: 0,
            outputTokens: 0,
            ...(audioSeconds ? { audioSeconds } : {}),
            ...(info.price ? { price: info.price } : {}),
          }
          this.end(request)
          return result
        } catch (error) {
          this.end(request, errorText(error))
          throw error
        }
      },
    }
  }

  private middleware(info: RecordingInfo): LanguageModelV4Middleware {
    return {
      specificationVersion: 'v4',
      wrapStream: async ({ doStream, params }) => {
        if (!this.enabled) return doStream()
        const request = this.start(info, params)
        try {
          const result = await this.connected(request, doStream)
          request.body = withoutFiles(result.request?.body)
          const record = new TransformStream<LanguageModelV4StreamPart, LanguageModelV4StreamPart>({
            transform: (part, controller) => {
              // The provider's events as it sent them, there only for the stream watchdog to see
              // something arrive: the parts made from them are recorded already.
              if (part.type !== 'raw') this.add(request, part, info.price)
              controller.enqueue(part)
            },
            flush: () => this.end(request),
            // Stopping the reply, or the stream failing partway, e.g. a dropped connection.
            cancel: (reason) => this.end(request, endedEarly(reason)),
          })
          return { ...result, stream: result.stream.pipeThrough(record) }
        } catch (error) {
          this.end(request, errorText(error))
          throw error
        }
      },
      wrapGenerate: async ({ doGenerate, params }) => {
        if (!this.enabled) return doGenerate()
        const request = this.start(info, params)
        try {
          const result = await this.connected(request, doGenerate)
          request.body = withoutFiles(result.request?.body)
          const { content, finishReason, usage } = result
          this.add(request, { type: 'result', content, finishReason, usage }, info.price)
          // The metadata says what OpenRouter billed, which the cache's prices alone can't tell (7.9).
          request.usage = withPrice(fromProviderUsage(usage, result.providerMetadata), info.price)
          this.end(request)
          return result
        } catch (error) {
          this.end(request, errorText(error))
          throw error
        }
      },
    }
  }

  private start(info: RecordingInfo, params: LanguageModelV4CallOptions): RecordedRequest {
    // The signal and headers are plumbing, not part of what the model is asked.
    const call: Partial<LanguageModelV4CallOptions> = { ...params }
    delete call.abortSignal
    delete call.headers
    const diagnosis = info.diagnoser?.next()
    const request = this.track({
      id: randomUUID(),
      label: info.label,
      model: info.ref,
      startedAt: Date.now(),
      call: withoutFiles(call),
      // Before the files are left out, which the estimate counts.
      estimate: estimateRequest(params.prompt, params.tools),
      events: [],
    })
    void diagnosis?.then(({ messageId, diagnosis }) => {
      if (messageId) request.messageId = messageId
      request.cacheDiagnosis = diagnosis
      this.onChange()
    })
    return request
  }

  /**
   * Makes the call, timing its connection for the inspector (12.15): opening it, or finding one
   * open, sending, and the answer beginning.
   */
  private connected<T>(request: RecordedRequest, call: () => PromiseLike<T>): Promise<T> {
    request.connection = {}
    return timeConnection(request.connection, call)
  }

  /** Keeps a request that's starting, dropping the oldest past KEEP. */
  private track(request: RecordedRequest): RecordedRequest {
    this.requests.push(request)
    if (this.requests.length > KEEP) this.requests.shift()
    this.onChange()
    return request
  }

  private add(
    request: RecordedRequest,
    part: LanguageModelV4StreamPart | ({ type: 'result' } & Record<string, unknown>),
    price: ModelPrice | undefined,
  ): void {
    request.events.push({ at: Date.now() - request.startedAt, part: withoutFiles(part) })
    if (part.type === 'finish') request.usage = withPrice(fromProviderUsage(part.usage, part.providerMetadata), price)
    else if (part.type === 'error') request.error = errorText(part.error)
    this.onChange()
  }

  private end(request: RecordedRequest, error?: string): void {
    request.duration ??= Date.now() - request.startedAt
    if (error) request.error ??= error
    this.onChange()
  }
}

interface RecordingInfo {
  ref: ModelRef
  label: RequestLabel
  price?: ModelPrice
  diagnoser?: CacheDiagnoser
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** Why a stream ended before it finished: you stopped it (no reason, or an abort), or it failed. */
const endedEarly = (reason: unknown): string =>
  reason === undefined || (reason instanceof Error && reason.name === 'AbortError') ? 'Stopped.' : errorText(reason)

/**
 * A copy that's safe to keep and send to the UI: images and files become a note of their size,
 * so 50 requests with attachments don't fill memory, errors become their message and dates their
 * ISO string.
 */
export function withoutFiles(value: unknown): unknown {
  if (value instanceof Uint8Array) return `[${value.byteLength.toLocaleString('en-US')} bytes]`
  if (value instanceof ArrayBuffer) return `[${value.byteLength.toLocaleString('en-US')} bytes]`
  if (value instanceof URL) return value.href
  if (value instanceof Date) return value.toISOString()
  if (value instanceof Error) return errorText(value)
  if (typeof value === 'string') {
    const base64 = value.replace(/^data:[^;]+;base64,/, '')
    if (base64.length > LONG_BASE64 && /^[A-Za-z0-9+/]+=*$/.test(base64)) {
      return `[base64, ${Math.round((base64.length * 3) / 4).toLocaleString('en-US')} bytes]`
    }
    return value
  }
  if (Array.isArray(value)) return value.map(withoutFiles)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).flatMap(([key, item]) => (typeof item === 'function' ? [] : [[key, withoutFiles(item)]])),
    )
  }
  return value
}
