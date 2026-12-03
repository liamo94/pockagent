import { APICallError } from 'ai'
import { describe, expect, it } from 'vitest'
import { planRetry } from './retry'

const failure = (statusCode: number, headers?: Record<string, string>) =>
  new APICallError({
    message: 'failed',
    url: 'https://example.com',
    requestBodyValues: {},
    statusCode,
    responseHeaders: headers,
  })

describe('planRetry', () => {
  it('waits twice as long each time', () => {
    expect([0, 1, 2].map((retries) => planRetry(failure(529), retries)?.delay)).toEqual([1000, 2000, 4000])
    expect(planRetry(failure(529), 3)).toBeNull()
  })

  it('waits as long as the provider asks', () => {
    expect(planRetry(failure(429, { 'retry-after': '4' }), 0)).toEqual({ delay: 4000, reason: 'Rate limited' })
    expect(planRetry(failure(429, { 'retry-after-ms': '1500', 'retry-after': '2' }), 0)?.delay).toBe(1500)
    const now = Date.parse('2026-12-03T12:00:00Z')
    expect(planRetry(failure(503, { 'retry-after': 'Thu, 03 Dec 2026 12:00:05 GMT' }), 0, now)?.delay).toBe(5000)
  })

  it('gives up rather than make you wait a long time', () => {
    expect(planRetry(failure(429, { 'retry-after': '60' }), 0)).toBeNull()
  })

  it('retries what might clear up by itself', () => {
    expect(planRetry(failure(500), 0)?.reason).toBe('Provider error')
    expect(planRetry(new TypeError('terminated', { cause: new Error('other side closed') }), 0)?.reason).toBe(
      'Connection dropped',
    )
  })

  it('leaves the rest to you', () => {
    expect(planRetry(failure(401), 0)).toBeNull()
    expect(planRetry(failure(400), 0)).toBeNull()
    expect(planRetry(new TypeError('fetch failed'), 0)).toBeNull()
  })
})
