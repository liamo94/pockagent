import type { CacheDiagnosis, RecordedRequest, RequestLabel, RequestSummary } from './types'

/**
 * How the inspector reads a recorded request (core/ai/recorder.ts): what was sent, laid out by
 * kind, and the stream with its timings. See docs/concepts/requests.md.
 */

export const REQUEST_KINDS: Record<RequestLabel['kind'], string> = {
  reply: 'Reply',
  continue: 'Continue',
  title: 'Title',
  summary: 'Summary',
  recap: 'Recap',
  replay: 'Replay',
  transcription: 'Transcription',
  description: 'Image description',
  speech: 'Read aloud',
  'commit-message': 'Commit message',
  btw: 'Side question',
  image: 'Picture',
  embedding: 'Embeddings',
}

/** A part of a message that was sent: text as text, anything else (an image, a tool call) as data. */
export type SentPart = { type: 'text' | 'reasoning'; text: string } | { type: string; detail: Record<string, unknown> }

export interface SentCall {
  /** Everything but the prompt and the tools: the longest reply, the reasoning level, provider options. */
  settings: [string, unknown][]
  /**
   * The prompt, the system prompt first: what the model reads, in the AI SDK's words. `breakpoint`
   * marks a message that ends with a prompt cache breakpoint (see docs/concepts/prompt-caching.md).
   */
  messages: { role: string; parts: SentPart[]; breakpoint?: true }[]
  tools: { name: string; description?: string; schema?: unknown }[]
}

type Loose = Record<string, unknown>
const isObject = (value: unknown): value is Loose => !!value && typeof value === 'object' && !Array.isArray(value)

function sentPart(part: unknown): SentPart {
  if (!isObject(part)) return { type: 'unknown', detail: { value: part } }
  const { type, ...given } = part
  // The AI SDK puts `providerOptions: undefined` on every reply's text, which says nothing.
  const rest = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined))
  if ((type === 'text' || type === 'reasoning') && typeof rest.text === 'string' && Object.keys(rest).length === 1) {
    return { type, text: rest.text }
  }
  return { type: String(type), detail: rest }
}

/** Whether any provider's options on a message ask to cache the prompt up to it (`cacheControl`). */
const hasBreakpoint = (options: unknown): boolean =>
  isObject(options) && Object.values(options).some((o) => isObject(o) && o.cacheControl !== undefined)

/** A recorded request's `call`, laid out for reading. Tolerates anything, since it's only data. */
export function describeCall(call: unknown): SentCall {
  const { prompt, tools, ...settings } = isObject(call) ? call : {}
  const messages = (Array.isArray(prompt) ? prompt : []).filter(isObject).map((message) => ({
    role: String(message.role),
    parts:
      typeof message.content === 'string'
        ? [sentPart({ type: 'text', text: message.content })]
        : (Array.isArray(message.content) ? message.content : []).map(sentPart),
    ...(hasBreakpoint(message.providerOptions) ? { breakpoint: true as const } : {}),
  }))
  return {
    settings: Object.entries(settings).filter(([, value]) => value !== undefined),
    messages,
    tools: (Array.isArray(tools) ? tools : []).filter(isObject).map((tool) => ({
      name: String(tool.name),
      ...(typeof tool.description === 'string' ? { description: tool.description } : {}),
      ...(tool.inputSchema !== undefined ? { schema: tool.inputSchema } : {}),
    })),
  }
}

/** A transcription's request and reply (RequestRecorder.wrapTranscription), laid out for reading. */
export interface SentTranscription {
  audio: { name: string; mediaType: string; size: string }
  /** Anything else it was sent: provider options. */
  settings: [string, unknown][]
  /** Null until it comes back. */
  transcript: {
    text: string
    language: string | null
    seconds: number | null
    segments: { text: string; start: number; end: number }[]
  } | null
}

export function describeTranscription(request: RecordedRequest): SentTranscription {
  const { audio, mediaType, ...settings } = isObject(request.call) ? request.call : {}
  const result = request.events.map(({ part }) => part).find((part) => isObject(part) && part.type === 'result')
  const segments = isObject(result) && Array.isArray(result.segments) ? result.segments.filter(isObject) : []
  return {
    audio: {
      name: request.label.fileName ?? 'Audio',
      mediaType: typeof mediaType === 'string' ? mediaType : '',
      // withoutFiles left a note of its size: "[1,234 bytes]".
      size: typeof audio === 'string' ? audio.replace(/^\[(?:base64, )?|\]$/g, '') : '',
    },
    // The AI SDK always sends `providerOptions: {}`, which says nothing.
    settings: Object.entries(settings).filter(
      ([, value]) => value !== undefined && !(isObject(value) && Object.keys(value).length === 0),
    ),
    transcript: isObject(result)
      ? {
          text: typeof result.text === 'string' ? result.text : '',
          language: typeof result.language === 'string' ? result.language : null,
          seconds: typeof result.durationInSeconds === 'number' ? result.durationInSeconds : null,
          segments: segments.map((s) => ({
            text: String(s.text),
            start: Number(s.startSecond),
            end: Number(s.endSecond),
          })),
        }
      : null,
  }
}

/**
 * What a request got back, as text: the reply and its thinking, put together from the stream's
 * deltas (or a call that didn't stream's result). For comparing a replay with the original.
 */
export function replyOf(request: RecordedRequest): { text: string; reasoning: string } {
  const reply = { text: '', reasoning: '' }
  for (const { part } of request.events) {
    if (!isObject(part)) continue
    if (part.type === 'text-delta' && typeof part.delta === 'string') reply.text += part.delta
    else if (part.type === 'reasoning-delta' && typeof part.delta === 'string') reply.reasoning += part.delta
    else if (part.type === 'result' && Array.isArray(part.content)) {
      for (const block of part.content.filter(isObject)) {
        if (block.type === 'text' && typeof block.text === 'string') reply.text += block.text
        if (block.type === 'reasoning' && typeof block.text === 'string') reply.reasoning += block.text
      }
    }
  }
  return reply
}

/** One stream part, for the raw stream view. A delta shows its text; anything else its data. */
export interface StreamRow {
  at: number
  type: string
  text?: string
  detail?: Record<string, unknown>
}

export function streamRows(request: RecordedRequest): StreamRow[] {
  return request.events.map(({ at, part }) => {
    const { type, ...rest } = isObject(part) ? part : { type: 'unknown', value: part }
    if (typeof rest.delta === 'string') {
      // The part's id only says which block the delta belongs to.
      const other = Object.fromEntries(Object.entries(rest).filter(([key]) => key !== 'id' && key !== 'delta'))
      return { at, type: String(type), text: rest.delta, ...(Object.keys(other).length ? { detail: other } : {}) }
    }
    return { at, type: String(type), ...(Object.keys(rest).length ? { detail: rest } : {}) }
  })
}

export interface Timings {
  /** Milliseconds until the first words (text or thinking) arrived. Null for a call that doesn't stream. */
  firstWords: number | null
  /** Milliseconds from start to end, once it's done. */
  total: number | null
  /** Output tokens a second once words were arriving: how fast the model writes. */
  tokensPerSecond: number | null
}

export function requestTimings(request: RecordedRequest): Timings {
  const first = request.events.find(
    ({ part }) => isObject(part) && (part.type === 'text-delta' || part.type === 'reasoning-delta'),
  )
  const firstWords = first?.at ?? null
  const total = request.duration ?? null
  const writing = total !== null && firstWords !== null ? (total - firstWords) / 1000 : 0
  const output = request.usage?.outputTokens ?? 0
  return { firstWords, total, tokensPerSecond: writing > 0 && output > 0 ? output / writing : null }
}

/**
 * Which request the inspector opens at: the latest one behind the reply `messageId`, or else the
 * newest. Null when that reply wasn't recorded, or nothing has been yet.
 */
export function openingRequest(requests: RequestSummary[], messageId?: string): string | null {
  // A replay names the reply too, but the reply's own request is the one it asked for.
  const found = messageId
    ? requests.findLast((r) => r.label.messageId === messageId && r.label.kind !== 'replay')
    : requests.at(-1)
  return found?.id ?? null
}

/**
 * The request a prompt diff compares `id` with: for a replay, the request it replays; otherwise the
 * one before it that sent the same chat. Replays and side questions are left out of that, since
 * they aren't part of the chat. Null when there's none, or it's no longer kept.
 */
export function previousRequest(requests: RequestSummary[], id: string): RequestSummary | null {
  const at = requests.findIndex((r) => r.id === id)
  const current = requests[at]
  if (!current || !sendsWholeChat(current.label)) return null
  if (current.label.kind === 'replay') return requests.find((r) => r.id === current.label.replays) ?? null
  return (
    requests
      .slice(0, at)
      .findLast(
        (r) =>
          r.label.chatId === current.label.chatId &&
          sendsWholeChat(r.label) &&
          r.label.kind !== 'replay' &&
          r.label.kind !== 'btw',
      ) ?? null
  )
}

/**
 * Whether a request sent the whole chat: replies, replays and side questions do, while a title or
 * summary sends a prompt of its own.
 */
export const sendsWholeChat = (label: RequestLabel): boolean =>
  label.kind === 'reply' || label.kind === 'continue' || label.kind === 'replay' || label.kind === 'btw'

/**
 * Whether the inspector can send a request again. A reply's can be rebuilt from the messages before
 * it. A continued reply's can't: it was sent the reply's first part, which has since grown.
 */
export const canReplay = (label: RequestLabel): boolean => label.kind === 'reply' || label.kind === 'replay'

/** The system prompt a recorded request sent, as text: what Replay starts from. */
export function recordedInstructions(call: unknown): string {
  return describeCall(call)
    .messages.filter((m) => m.role === 'system')
    .flatMap((m) => m.parts.map((p) => ('text' in p ? p.text : '')))
    .join('\n\n')
}

const REASONS: Record<string, string> = {
  model_changed: 'the model changed',
  system_changed: 'the system prompt changed',
  tools_changed: 'the tools changed',
  messages_changed: 'an earlier message changed',
  previous_message_not_found: 'Anthropic no longer has the last request to compare',
  unavailable: 'Anthropic couldn’t compare (a setting like thinking changed, or the chat is very long)',
}

/**
 * What Anthropic's cache diagnostics said about a request (core/ai/cache-diagnosis.ts), in a few
 * words for the inspector beside Prompt cache. Null when there's nothing to say.
 */
export function cacheDiagnosisText(diagnosis: CacheDiagnosis | undefined): string | null {
  if (!diagnosis) return null
  switch (diagnosis.state) {
    case 'first':
      return null
    case 'matched':
      return 'Matched the last request'
    case 'pending':
      return 'Still comparing when the reply started'
    case 'failed':
      return null
    case 'changed': {
      const why = REASONS[diagnosis.reason] ?? diagnosis.reason.replaceAll('_', ' ')
      const missed = diagnosis.missedTokens
        ? ` (about ${diagnosis.missedTokens.toLocaleString('en-US')} tokens after it)`
        : ''
      return `${why.charAt(0).toUpperCase()}${why.slice(1)}${missed}`
    }
  }
}

/** The AI SDK's call settings in words (12.24), the raw key and value kept for hovering. */
const SETTING_NAMES: Record<string, string> = {
  maxOutputTokens: 'Longest reply',
  temperature: 'Temperature',
  topP: 'Top P',
  topK: 'Top K',
  presencePenalty: 'Presence penalty',
  frequencyPenalty: 'Frequency penalty',
  stopSequences: 'Stops at',
  seed: 'Seed',
  responseFormat: 'Reply shape',
  toolChoice: 'Tools',
  includeRawChunks: 'Raw stream parts',
  reasoning: 'Thinking',
  providerOptions: 'Provider options',
  headers: 'Headers',
}

/**
 * One of a request's settings as a person reads it: "Tools: the model decides" for
 * `toolChoice: { type: 'auto' }`. Ones it doesn't know keep their key, and a value it can't put in
 * words stays as JSON.
 */
export function settingInWords(key: string, value: unknown): { name: string; value: string; words: boolean } {
  const name = SETTING_NAMES[key] ?? key
  const said = (text: string) => ({ name, value: text, words: true })
  if (key === 'toolChoice' && isObject(value)) {
    if (value.type === 'auto') return said('The model decides')
    if (value.type === 'required') return said('Must use one')
    if (value.type === 'none') return said('None this time')
    if (value.type === 'tool') return said(`Must use ${String(value.toolName)}`)
  }
  if (key === 'includeRawChunks') return said(value ? 'Asked for' : 'Not asked for')
  if (key === 'maxOutputTokens' && typeof value === 'number') return said(`${value.toLocaleString('en-US')} tokens`)
  if (key === 'reasoning' && typeof value === 'string')
    return said(value === 'provider-default' ? 'The provider’s default' : value)
  if (key === 'responseFormat' && isObject(value)) return said(value.type === 'json' ? 'JSON' : 'Text')
  if (typeof value === 'number' || typeof value === 'string') return said(String(value))
  return { name, value: JSON.stringify(value, null, 2), words: false }
}

/**
 * Whether a request's error is only that it was stopped (12.24): you pressed Stop, or the chat
 * moved on. The provider's own aborts say "aborted" too; a timeout says so and is a real failure.
 */
export const wasStopped = (error: string | undefined): boolean =>
  !!error && /\babort/i.test(error) && !/time(d)? ?out/i.test(error)
