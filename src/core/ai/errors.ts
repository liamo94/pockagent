import { APICallError, RetryError } from 'ai'

/** A short, readable reason for a failed request. */
export function describeError(error: unknown): string {
  // The AI SDK retries 429s and 5xx itself, then wraps the last failure in a RetryError.
  if (RetryError.isInstance(error)) return describeError(error.lastError)
  if (error instanceof Error && error.name === 'AbortError') return 'Stopped.'
  if (APICallError.isInstance(error)) {
    switch (error.statusCode) {
      case 401:
        return 'The provider rejected this API key. Check it in Settings.'
      case 403:
        // The key works, but the account can't do this, e.g. a model that needs verification.
        // The provider's own message says what's missing.
        return `The provider refused this request: ${error.message}`
      case 404:
        return 'This model isn’t available for your key.'
      case 429:
        return 'Rate limited by the provider. Wait a moment and retry.'
      case 529:
      case 503:
        return 'The provider is overloaded right now. Try again shortly.'
    }
    if (!error.statusCode) return 'Couldn’t reach the provider. Check your connection.'
  }
  const message = error instanceof Error ? error.message : String(error)
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|network/i.test(message)) {
    return 'Couldn’t reach the provider. Check your connection.'
  }
  return message
}
