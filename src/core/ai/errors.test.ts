import { APICallError, RetryError } from 'ai'
import { describe, expect, it } from 'vitest'
import { describeError } from './errors'

const apiError = (statusCode: number, message: string) =>
  new APICallError({ message, url: 'https://example.com', requestBodyValues: {}, statusCode })

describe('describeError', () => {
  it('blames the key only when the provider rejects it', () => {
    expect(describeError(apiError(401, 'invalid x-api-key'))).toBe(
      'The provider rejected this API key. Check it in Settings.',
    )
    expect(describeError(apiError(403, 'Your organization must be verified to use this model.'))).toBe(
      'The provider refused this request: Your organization must be verified to use this model.',
    )
  })

  it('describes the last error after the SDK gives up retrying', () => {
    const last = apiError(429, 'This request would exceed the rate limit for your organization.')
    const error = new RetryError({
      message: 'Failed after 3 attempts.',
      reason: 'maxRetriesExceeded',
      errors: [last, last, last],
    })
    expect(describeError(error)).toBe('Rate limited by the provider. Wait a moment and retry.')
  })
})
