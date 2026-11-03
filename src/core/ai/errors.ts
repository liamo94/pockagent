import { APICallError } from 'ai'

/** A short, readable reason for a failed request. */
export function describeError(error: unknown): string {
  if (error instanceof Error && error.name === 'AbortError') return 'Stopped.'
  if (APICallError.isInstance(error)) {
    switch (error.statusCode) {
      case 401:
      case 403:
        return 'The provider rejected this API key. Check it in Settings.'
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
