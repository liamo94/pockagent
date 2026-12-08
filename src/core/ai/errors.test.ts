import { APICallError, RetryError, StreamProviderError } from 'ai'
import { describe, expect, it } from 'vitest'
import { classifyError, describeError, errorAction } from './errors'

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

describe('classifyError', () => {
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
