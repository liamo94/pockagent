import { APICallError, EmptyResponseBodyError, RetryError, StreamProviderError } from 'ai'
import { describe, expect, it } from 'vitest'
import { classifyError, describeError, errorAction, keyCantUse } from './errors'

/** A failed HTTP request with the body the provider sent, which is what the SDK throws. */
const apiError = (statusCode: number, body: object | string) =>
  new APICallError({
    message: 'from the SDK',
    url: 'https://example.com',
    requestBodyValues: {},
    statusCode,
    responseBody: typeof body === 'string' ? body : JSON.stringify(body),
  })

// Response bodies as the providers send them.
const anthropic = (type: string, message: string) => ({ type: 'error', error: { type, message } })
const openai = (type: string | null, code: string | null, message: string) => ({
  error: { message, type, param: null, code },
})

const gemini = (code: number, status: string, message: string) => ({ error: { code, message, status } })

const kindOf = (error: unknown) => classifyError(error).kind

// What Gemini said on 7.8's free-tier key (2026-12-09), shortened.
const freeTier = (limit: number) =>
  apiError(
    429,
    gemini(
      429,
      'RESOURCE_EXHAUSTED',
      `You exceeded your current quota, please check your plan and billing details.\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_input_token_count, limit: ${limit}, model: gemini-omni-1.2-flash`,
    ),
  )
const retired = apiError(
  404,
  gemini(
    404,
    'NOT_FOUND',
    'This model models/gemini-2.5-flash is no longer available to new users. Please update your code to use models/gemini-3.5-flash-lite.',
  ),
)

describe('classifyError', () => {
  it('reads Gemini’s free-tier quota as a model it doesn’t include, or a limit to wait out, not credit', () => {
    expect(classifyError(freeTier(0))).toEqual({
      kind: 'model-unavailable',
      message: expect.stringContaining('free tier doesn’t include this model'),
    })
    expect(kindOf(freeTier(15))).toBe('rate-limited')
  })

  it('says what Gemini’s quota past its free tier means, not that credit ran out (9.4)', () => {
    // What Google said on Liam's free key with web search on (2026-12-13).
    const quota = apiError(
      429,
      gemini(
        429,
        'RESOURCE_EXHAUSTED',
        'You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits.',
      ),
    )
    expect(classifyError(quota)).toEqual({ kind: 'out-of-credit', message: expect.stringContaining('turn Web off') })
  })

  it('reads Gemini’s and OpenRouter’s ways of saying it', () => {
    expect(
      kindOf(
        apiError(
          400,
          gemini(
            400,
            'INVALID_ARGUMENT',
            'The input token count (1200000) exceeds the maximum number of tokens allowed (1048576).',
          ),
        ),
      ),
    ).toBe('too-long')
    expect(
      kindOf(
        apiError(402, {
          error: { code: 402, message: 'Insufficient credits. Add more using https://openrouter.ai/credits' },
        }),
      ),
    ).toBe('out-of-credit')
  })

  it('tells a prompt that is too long from other bad requests', () => {
    expect(
      kindOf(apiError(400, anthropic('invalid_request_error', 'prompt is too long: 215332 tokens > 200000 maximum'))),
    ).toBe('too-long')
    expect(
      kindOf(
        apiError(
          400,
          openai(
            'invalid_request_error',
            'context_length_exceeded',
            'Your input exceeds the context window of this model. Please adjust your input and try again.',
          ),
        ),
      ),
    ).toBe('too-long')
    expect(
      kindOf(apiError(413, anthropic('request_too_large', 'Request exceeds the maximum allowed number of bytes.'))),
    ).toBe('too-long')
    expect(kindOf(apiError(400, anthropic('invalid_request_error', 'max_tokens: must be at least 1')))).toBe('other')
  })

  it('recognises an empty account, even when OpenAI sends it as a 429', () => {
    expect(
      kindOf(
        apiError(
          400,
          anthropic(
            'invalid_request_error',
            'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.',
          ),
        ),
      ),
    ).toBe('out-of-credit')
    expect(
      kindOf(
        apiError(
          429,
          openai(
            'insufficient_quota',
            'insufficient_quota',
            'You exceeded your current quota, please check your plan and billing details.',
          ),
        ),
      ),
    ).toBe('out-of-credit')
    expect(
      kindOf(
        apiError(
          429,
          openai(
            'tokens',
            'rate_limit_exceeded',
            'Rate limit reached for gpt-4o on tokens per min (TPM): Limit 30000.',
          ),
        ),
      ),
    ).toBe('rate-limited')
  })

  it('blames the key only when the provider rejects it', () => {
    expect(describeError(apiError(401, anthropic('authentication_error', 'invalid x-api-key')))).toBe(
      'The provider rejected this API key. Check it in Settings.',
    )
    // Gemini sends a bad key as a 400.
    expect(
      kindOf(apiError(400, gemini(400, 'INVALID_ARGUMENT', 'API key not valid. Please pass a valid API key.'))),
    ).toBe('bad-key')
    expect(
      describeError(
        apiError(403, anthropic('permission_error', 'Your organization must be verified to use this model.')),
      ),
    ).toBe('The provider refused this request: Your organization must be verified to use this model.')
  })

  it('sorts overloaded and broken servers', () => {
    expect(kindOf(apiError(529, anthropic('overloaded_error', 'Overloaded')))).toBe('overloaded')
    expect(
      kindOf(apiError(503, openai('server_error', null, 'The engine is currently overloaded, please try again later'))),
    ).toBe('overloaded')
    expect(kindOf(apiError(500, anthropic('api_error', 'Internal server error')))).toBe('server-error')
    expect(kindOf(apiError(502, '<html>Bad gateway</html>'))).toBe('server-error')
  })

  it('reads errors that arrive partway through a stream', () => {
    // What streamText hands over when Anthropic sends an error event mid-reply.
    const midStream = new StreamProviderError({
      message: 'Overloaded',
      type: 'overloaded_error',
      statusCode: 529,
      isRetryable: true,
    })
    expect(classifyError(midStream)).toEqual({
      kind: 'overloaded',
      message: 'The provider is overloaded right now. Try again shortly, or switch model.',
    })
  })

  it('tells a dropped connection from no connection', () => {
    expect(kindOf(new TypeError('terminated', { cause: new Error('other side closed') }))).toBe('dropped')
    expect(kindOf(new TypeError('fetch failed'))).toBe('offline')
    expect(
      kindOf(new APICallError({ message: 'Cannot connect to API', url: 'https://example.com', requestBodyValues: {} })),
    ).toBe('offline')
  })

  it('reads a reply cut off partway as a dropped connection, as the AI SDK wraps it', () => {
    // What a real connection closing mid-stream throws (found against a local server, 10WH): the
    // SDK's wrapper around undici's "terminated", with the 200 the answer began with.
    const cutOff = new APICallError({
      message: 'Failed to process successful response',
      cause: new TypeError('terminated', { cause: new Error('other side closed') }),
      statusCode: 200,
      url: 'https://example.com',
      requestBodyValues: {},
    })
    expect(classifyError(cutOff)).toEqual({
      kind: 'dropped',
      message: 'The connection dropped before the reply finished. Retry to get the whole reply.',
    })
  })

  it('reads a cut-off reply from its causes, whatever the SDK calls its wrapper', () => {
    const wrapped = (cause: Error, statusCode = 200) =>
      new APICallError({
        message: 'Reworded by an SDK update',
        cause,
        statusCode,
        url: 'https://example.com',
        requestBodyValues: {},
      })
    const bodyTimeout = Object.assign(new Error('Body Timeout Error'), { code: 'UND_ERR_BODY_TIMEOUT' })
    expect(kindOf(wrapped(new TypeError('terminated', { cause: new Error('other side closed') })))).toBe('dropped')
    expect(kindOf(wrapped(new TypeError('terminated', { cause: bodyTimeout })))).toBe('dropped')
    expect(kindOf(wrapped(bodyTimeout))).toBe('dropped')
    // A 200 with nothing in it never dropped: it isn't retried as one.
    expect(kindOf(wrapped(new EmptyResponseBodyError()))).not.toBe('dropped')
    // An answer that was a failure keeps what its status says, even if reading its body broke.
    expect(kindOf(wrapped(new TypeError('terminated'), 503))).toBe('overloaded')
    // So does a provider's error partway through a stream.
    expect(
      kindOf(
        new StreamProviderError({ message: 'socket hang up', type: 'api_error', statusCode: 502, isRetryable: true }),
      ),
    ).toBe('server-error')
    // And a thrown string still reads as what it says.
    expect(kindOf('terminated')).toBe('dropped')
  })

  it('reads the plain-text errors that harnesses like Claude Code throw', () => {
    expect(kindOf(new Error('Prompt is too long'))).toBe('too-long')
    expect(kindOf(new Error('Claude is overloaded right now. Try again shortly.'))).toBe('overloaded')
    expect(classifyError(new Error('Your Claude account is on hold.'))).toEqual({
      kind: 'other',
      message: 'Your Claude account is on hold.',
    })
  })

  it('describes the last error after the SDK gives up retrying', () => {
    const last = apiError(429, anthropic('rate_limit_error', 'This request would exceed the rate limit.'))
    const error = new RetryError({
      message: 'Failed after 3 attempts.',
      reason: 'maxRetriesExceeded',
      errors: [last, last, last],
    })
    expect(describeError(error)).toBe('Rate limited by the provider. Wait a moment and retry.')
  })
})

describe('errorAction', () => {
  it('offers the step most likely to help', () => {
    expect(errorAction('bad-key', null)).toEqual({ type: 'open-settings' })
    expect(errorAction('not-running', null, 'ollama')).toEqual({ type: 'start-app', providerId: 'ollama' })
    expect(errorAction('out-of-credit', 'https://example.com/billing')).toEqual({
      type: 'open-billing',
      url: 'https://example.com/billing',
    })
    expect(errorAction('too-long', null)).toEqual({ type: 'new-chat' })
    expect(errorAction('overloaded', null)).toEqual({ type: 'switch-model' })
  })

  it('leaves errors that only need another try to the Retry button', () => {
    expect(errorAction('rate-limited', null)).toBeNull()
    expect(errorAction('dropped', null)).toBeNull()
    expect(errorAction('out-of-credit', null)).toBeNull()
  })
})

describe('keyCantUse', () => {
  it('is a model the key can never use, not one that can’t answer now', () => {
    expect(keyCantUse(retired)).toBe(true)
    expect(keyCantUse(freeTier(0))).toBe(true)
    expect(keyCantUse(freeTier(15))).toBe(false)
    expect(keyCantUse(apiError(503, gemini(503, 'UNAVAILABLE', 'The model is overloaded.')))).toBe(false)
  })

  it('isn’t OpenRouter finding no host for the request', () => {
    const noHost = apiError(404, {
      error: { code: 404, message: 'No endpoints found that can handle the requested parameters.' },
    })
    expect(kindOf(noHost)).toBe('model-unavailable')
    expect(keyCantUse(noHost)).toBe(false)
  })
})
