/**
 * A harness asking you for a secret it needs to run a command (a token, a password, a one-time
 * code), on a card of its own. What you type never reaches the model: pockagent keeps it, and the
 * model gets a path to name in the command, where the file is only while a command you allowed
 * runs. See core/ai/tools/request-secret.ts.
 */

/** The tool's name, as the model calls it and pockagent shows it. */
export const REQUEST_SECRET_TOOL = 'request_secret'

/** The key your answer comes back under, in the card's `answers`. */
export const SECRET_ANSWER = 'secret'

export interface SecretRequest {
  /** What it is: "npm one-time password". */
  label: string
  /** Why it needs it: "to publish 1.2.0 to npm". */
  reason: string
}

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/** What a call asks for, or null if it isn't a request for a secret. */
export function secretRequestOf(toolName: string, input: unknown): SecretRequest | null {
  if (toolName !== REQUEST_SECRET_TOOL) return null
  const given = (input ?? {}) as Record<string, unknown>
  return { label: str(given.label) || 'A secret', reason: str(given.reason) }
}

/** Its call in a few words, for its row: "Ask you for npm one-time password". */
export const describeSecretRequest = (input: unknown): string =>
  `Ask you for ${secretRequestOf(REQUEST_SECRET_TOOL, input)!.label}`
