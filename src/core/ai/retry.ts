import { APICallError } from 'ai'
import { classifyError, type ErrorKind } from './errors'

/**
 * When to try a failed model call again, and how long to wait first. Only failures that might
 * clear up by themselves are worth it: a rate limit, a busy or broken server, a dropped
 * connection. Each wait is twice the last ("exponential backoff"), so a struggling provider gets
 * room to recover, unless the provider says how long to wait in a `retry-after` header.
 * The agent loop only retries before any words arrive, so a reply is never repeated.
 * See docs/concepts/streaming.md.
 */

export const MAX_RETRIES = 3

/** The first wait. Later ones double: 1s, 2s, 4s. */
const FIRST_WAIT = 1000

/** Past this, waiting in front of you is worse than showing the error and letting you retry. */
const LONGEST_WAIT = 30_000

/** A few words for the "Retrying in 4s" note, per kind of error worth retrying. */
const RETRY_REASONS: Partial<Record<ErrorKind, string>> = {
  'rate-limited': 'Rate limited',
  overloaded: 'Provider overloaded',
  'server-error': 'Provider error',
  dropped: 'Connection dropped',
}

export interface RetryPlan {
  /** How long to wait before the next try, in ms. */
  delay: number
  reason: string
}

/**
 * Whether to retry after `error`, and how long to wait. `retries` is how many retries have
 * already happened. null means give up and show the error.
 */
export function planRetry(error: unknown, retries: number, now = Date.now()): RetryPlan | null {
  const reason = RETRY_REASONS[classifyError(error).kind]
  if (!reason || retries >= MAX_RETRIES) return null
  const delay = retryAfter(error, now) ?? FIRST_WAIT * 2 ** retries
  return delay <= LONGEST_WAIT ? { delay, reason } : null
}

/** The wait the provider asked for, in ms. OpenAI sends `retry-after-ms`; both send `retry-after`. */
function retryAfter(error: unknown, now: number): number | null {
  if (!APICallError.isInstance(error)) return null
  const headers = error.responseHeaders ?? {}
  const ms = Number(headers['retry-after-ms'])
  if (headers['retry-after-ms'] && ms >= 0) return ms
  const value = headers['retry-after']
  if (!value) return null
  // Either a number of seconds or an HTTP date.
  const seconds = Number(value)
  if (!Number.isNaN(seconds)) return Math.max(0, seconds * 1000)
  const date = Date.parse(value)
  return Number.isNaN(date) ? null : Math.max(0, date - now)
}
