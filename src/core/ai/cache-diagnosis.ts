import type { CacheDiagnosis } from '@shared/types'

/**
 * Cache diagnostics: Anthropic can say why a request missed the prompt cache. Each request sends the
 * previous reply's message id, and the response says where this request first stopped matching
 * that one: the model, the system prompt, the tools or the messages. Without it, a miss is just a
 * zero in the usage. See docs/concepts/prompt-caching.md.
 *
 * `@ai-sdk/anthropic` has no option for it, so this is a fetch the provider is made with: it adds
 * the field and the beta header on the way out, and reads the answer on the way back, from the
 * response or the stream's first event. Only while requests are recorded, since only the inspector
 * shows it.
 */

export const CACHE_DIAGNOSIS_BETA = 'cache-diagnosis-2026-04-07'

/** What one response said: its message id, for the next request, and the diagnosis. */
export interface DiagnosisResult {
  messageId?: string
  diagnosis: CacheDiagnosis
}

/**
 * The diagnosis for each call made with one model, in order. Every call sends the id of the one
 * before it, so in the agent loop each step is compared with the last.
 */
export class CacheDiagnoser {
  private waiting: ((result: DiagnosisResult) => void)[] = []

  constructor(
    /** The message id of the last reply in this chat on this model, if one was recorded. */
    private previousId: string | null,
    private baseFetch: typeof globalThis.fetch = globalThis.fetch,
  ) {}

  /** What the next call's response will say. Ask before making the call. */
  next(): Promise<DiagnosisResult> {
    return new Promise((resolve) => this.waiting.push(resolve))
  }

  readonly fetch: typeof globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    // Only replies, not the token counter, which shares the provider.
    if (!/\/messages$/.test(new URL(url).pathname) || typeof init?.body !== 'string') {
      return this.baseFetch(input, init)
    }
    // Only a call the recorder is keeping: recording turned off partway through a reply sends the
    // rest of its calls without the beta flag.
    const settle = this.waiting.shift()
    if (!settle) return this.baseFetch(input, init)
    const body = {
      ...(JSON.parse(init.body) as Record<string, unknown>),
      diagnostics: { previous_message_id: this.previousId },
    }
    const headers = new Headers(init.headers)
    const betas = headers.get('anthropic-beta')
    headers.set('anthropic-beta', betas ? `${betas},${CACHE_DIAGNOSIS_BETA}` : CACHE_DIAGNOSIS_BETA)
    const asked = this.previousId
    let response: Response
    try {
      response = await this.baseFetch(input, { ...init, headers, body: JSON.stringify(body) })
    } catch (error) {
      settle({ diagnosis: { previousId: asked, state: 'failed' } })
      throw error
    }
    void readDiagnosis(response.clone(), asked).then((result) => {
      if (result.messageId) this.previousId = result.messageId
      settle(result)
    })
    return response
  }
}

/** The message id and diagnosis from a response: its JSON, or the stream's `message_start`. */
export async function readDiagnosis(response: Response, previousId: string | null): Promise<DiagnosisResult> {
  try {
    if (!response.ok) return { diagnosis: { previousId, state: 'failed' } }
    const message = response.headers.get('content-type')?.includes('text/event-stream')
      ? await messageStart(response)
      : ((await response.json()) as Record<string, unknown>)
    return {
      ...(typeof message?.id === 'string' ? { messageId: message.id } : {}),
      diagnosis: diagnosisOf(message?.diagnostics, previousId),
    }
  } catch {
    return { diagnosis: { previousId, state: 'failed' } }
  }
}

/** The message in a stream's first `message_start` event. Stops reading once it has it. */
async function messageStart(response: Response): Promise<Record<string, unknown> | undefined> {
  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader()
  if (!reader) return undefined
  let buffered = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return undefined
      buffered += value
      for (const line of buffered.split('\n').slice(0, -1)) {
        if (!line.startsWith('data:')) continue
        const event = JSON.parse(line.slice(5)) as { type?: string; message?: Record<string, unknown> }
        if (event.type === 'message_start') return event.message
      }
    }
  } finally {
    void reader.cancel()
  }
}

/**
 * Anthropic's `diagnostics`, in our words. Null means nothing changed before the last breakpoint
 * (or there was nothing to compare with), and `cache_miss_reason: null` that the comparison was
 * still running when the response started.
 */
export function diagnosisOf(diagnostics: unknown, previousId: string | null): CacheDiagnosis {
  if (previousId === null) return { previousId, state: 'first' }
  if (!diagnostics || typeof diagnostics !== 'object') return { previousId, state: 'matched' }
  const reason = (diagnostics as { cache_miss_reason?: unknown }).cache_miss_reason
  if (!reason || typeof reason !== 'object') return { previousId, state: 'pending' }
  const { type, cache_missed_input_tokens: missed } = reason as { type?: unknown; cache_missed_input_tokens?: unknown }
  return {
    previousId,
    state: 'changed',
    reason: typeof type === 'string' ? type : 'unavailable',
    ...(typeof missed === 'number' ? { missedTokens: missed } : {}),
  }
}
