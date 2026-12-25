import { APICallError, RetryError, StreamProviderError } from 'ai'
import type { ErrorAction, ProviderId } from '@shared/types'

/**
 * What went wrong with a request, sorted by what would fix it. Providers report the same problem
 * in different ways: OpenAI sends "out of credit" as a 429, the same status as a rate limit, and
 * Anthropic says a prompt is too long in a 400 with its own wording. See docs/concepts/streaming.md.
 */
export type ErrorKind =
  | 'stopped'
  | 'bad-key'
  | 'refused'
  | 'model-unavailable'
  | 'rate-limited'
  | 'out-of-credit'
  | 'too-long'
  | 'overloaded'
  | 'server-error'
  | 'offline'
  | 'not-running'
  | 'dropped'
  | 'other'

export interface ErrorInfo {
  kind: ErrorKind
  /** One sentence for the error box. */
  message: string
}

const KNOWN: Record<Exclude<ErrorKind, 'refused' | 'other' | 'not-running'>, string> = {
  stopped: 'Stopped.',
  'bad-key': 'The provider rejected this API key. Check it in Settings.',
  'model-unavailable': 'This model isn’t available for your key.',
  'rate-limited': 'Rate limited by the provider. Wait a moment and retry.',
  'out-of-credit': 'Your account with this provider is out of credit. Add some on its billing page to carry on.',
  'too-long': 'This chat is too long for the model to read. Start a new chat, or switch to a model that reads more.',
  overloaded: 'The provider is overloaded right now. Try again shortly, or switch model.',
  'server-error': 'The provider had a problem answering. Try again shortly.',
  offline: 'Couldn’t reach the provider. Check your connection.',
  dropped: 'The connection dropped before the reply finished. Retry to get the whole reply.',
}

const known = (kind: keyof typeof KNOWN): ErrorInfo => ({ kind, message: KNOWN[kind] })

/**
 * An error whose kind is already known, from something that names its errors without HTTP, like
 * Claude Code. Its message is kept, since it can say more than our sentence for the kind.
 */
export class KnownError extends Error {
  constructor(
    readonly kind: ErrorKind,
    message: string,
  ) {
    super(message)
    this.name = 'KnownError'
  }
}

/** What the provider said: its HTTP status, plus the code, type and message from its error body. */
interface ProviderProblem {
  status?: number
  code?: string
  type?: string
  message: string
}

export function classifyError(error: unknown): ErrorInfo {
  // Calls that use the AI SDK's own retries (titles) get the last failure wrapped in a RetryError.
  if (RetryError.isInstance(error)) return classifyError(error.lastError)
  if (error instanceof Error && error.name === 'AbortError') return known('stopped')
  if (error instanceof KnownError) return { kind: error.kind, message: error.message }
  // An APICallError without a status never got an answer.
  if (APICallError.isInstance(error) && !error.statusCode) return known('offline')
  // The connection closed partway through a reply, which the AI SDK may wrap (with the 200 the
  // answer began with). A failure the provider gave a status, as an answer or partway through a
  // stream, keeps what its status says.
  const problem = readProblem(error)
  if ((problem?.status ?? 0) < 300 && cutOff(error)) return known('dropped')
  if (problem) return classifyProblem(problem)

  const message = error instanceof Error ? error.message : String(error)
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|network/i.test(message)) return known('offline')
  // Harnesses like Claude Code report the provider's problem as plain text, with no status.
  return classifyProblem({ message })
}

/**
 * Whether the error, or anything down its chain of causes, says the connection closed partway
 * through a reply. Node's fetch says only "terminated" then, with undici's reason (the other side
 * closing, its body timeout) as the cause. Read from the causes, not the AI SDK's wrapper wording.
 */
function cutOff(error: unknown): boolean {
  if (typeof error === 'string') return CUT_OFF.test(error)
  let link = error
  for (let depth = 0; link instanceof Error && depth < 5; depth++, link = link.cause) {
    if (CUT_OFF.test(link.message)) return true
    const code = (link as { code?: unknown }).code
    if (code === 'UND_ERR_SOCKET' || code === 'UND_ERR_BODY_TIMEOUT' || code === 'ECONNRESET') return true
  }
  return false
}

const CUT_OFF = /^terminated$|other side closed|ECONNRESET|socket hang up/i

/** A short, readable reason for a failed request. */
export const describeError = (error: unknown): string => classifyError(error).message

/**
 * Whether the provider said this key can't use the model at all, rather than not right now: one
 * it no longer gives new users, or one the free tier doesn't include. Not OpenRouter's "No
 * endpoints found", a 404 too, which is about the request (a reply shape no host takes).
 */
export function keyCantUse(error: unknown): boolean {
  if (error instanceof KnownError || classifyError(error).kind !== 'model-unavailable') return false
  return !/no endpoints/i.test(readProblem(RetryError.isInstance(error) ? error.lastError : error)?.message ?? '')
}

/**
 * Gemini's free tier, which runs out by the minute and the day rather than by money. A limit of 0
 * is a model the free tier doesn't include at all (7.8 found Gemini's video model so), which is
 * hidden from then on (keyCantUse) until the key is added again.
 */
const FREE_TIER: Record<'model-unavailable' | 'rate-limited', string> = {
  'model-unavailable':
    'Gemini’s free tier doesn’t include this model. Pick another, or turn on billing for the key’s project in Google AI Studio, then add the key again in Settings to see the model.',
  'rate-limited': 'You’ve used Gemini’s free-tier allowance for this model for now. Wait a minute, or pick another.',
}

/** Gemini's quota, past its free tier's own limits: the free tier lacks it (web search), or the plan ran out. */
const GEMINI_QUOTA =
  'Google refused this as over the key’s quota. Its free tier doesn’t include web search, so turn Web off for this chat (or set up billing for the key’s project in Google AI Studio). On a paid plan, check its usage and limits there.'

function classifyProblem({ status, code, type, message }: ProviderProblem): ErrorInfo {
  const said = `${code ?? ''} ${type ?? ''} ${message}`
  // Its quota message reads like OpenAI's out of credit, but there's no credit to add.
  if (/free_tier/i.test(said)) {
    const kind = /limit: 0\b/.test(said) ? 'model-unavailable' : 'rate-limited'
    return { kind, message: FREE_TIER[kind] }
  }
  // Gemini's quota with no free-tier detail: on a free key, often web search, which its free tier
  // doesn't include (9.4, found on Liam's free key: chat answered, the same model with search was
  // refused). There may be no credit to add, so it says what to do instead.
  if (/exceeded your current quota/i.test(said) && /RESOURCE_EXHAUSTED|aistudio\.google\.com|ai\.dev\//i.test(said)) {
    return { kind: 'out-of-credit', message: GEMINI_QUOTA }
  }
  // Before rate limits: OpenAI sends this as a 429 too, but waiting won't help.
  // OpenRouter sends running out as a 402.
  if (
    status === 402 ||
    /insufficient_quota|insufficient credits|credit balance is too low|exceeded your current quota/i.test(said)
  ) {
    return known('out-of-credit')
  }
  if (
    status === 413 ||
    /context_length_exceeded|request_too_large|prompt is too long|context window|exceeds the maximum number of tokens/i.test(
      said,
    )
  ) {
    return known('too-long')
  }
  // Gemini sends a bad key as a 400.
  if (/API_KEY_INVALID|API key not valid/i.test(said)) return known('bad-key')
  switch (status) {
    case 401:
      return known('bad-key')
    case 403:
      // The key works, but the account can't do this, e.g. a model that needs verification.
      // The provider's own message says what's missing.
      return { kind: 'refused', message: `The provider refused this request: ${message}` }
    case 404:
      return known('model-unavailable')
    case 429:
      return known('rate-limited')
    case 503:
    case 529:
      return known('overloaded')
  }
  if (/overloaded/i.test(said)) return known('overloaded')
  if (status && status >= 500) return known('server-error')
  return { kind: 'other', message }
}

function readProblem(error: unknown): ProviderProblem | null {
  if (APICallError.isInstance(error)) {
    // Anthropic sends { type: 'error', error: { type, message } }; OpenAI sends { error: { message, type, code } };
    // Gemini sends { error: { code, message, status } }.
    const body = parseErrorBody(error.responseBody)
    return {
      status: error.statusCode,
      code: text(body?.code),
      type: text(body?.type) ?? text(body?.status),
      message: text(body?.message) ?? error.message,
    }
  }
  // An error event partway through a stream, e.g. Anthropic's overloaded_error. The provider
  // fills in the status it stands for.
  if (StreamProviderError.isInstance(error)) {
    return { status: error.statusCode, code: text(error.code), type: error.type, message: error.message }
  }
  return null
}

function parseErrorBody(body: string | undefined): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(body ?? '')
    return isRecord(parsed) && isRecord(parsed.error) ? parsed.error : null
  } catch {
    return null
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const text = (value: unknown): string | undefined =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : undefined

/**
 * The step most likely to fix a failed reply, shown as a button next to its error. Retry is
 * always there as well, so errors that only need another try get no action of their own.
 */
export function errorAction(kind: ErrorKind, billingUrl: string | null, providerId?: ProviderId): ErrorAction | null {
  switch (kind) {
    case 'not-running':
      return providerId ? { type: 'start-app', providerId } : null
    case 'bad-key':
      return { type: 'open-settings' }
    case 'out-of-credit':
      return billingUrl ? { type: 'open-billing', url: billingUrl } : null
    case 'too-long':
      return { type: 'new-chat' }
    case 'model-unavailable':
    case 'overloaded':
      return { type: 'switch-model' }
    default:
      return null
  }
}
