import { APICallError } from 'ai'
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
})
