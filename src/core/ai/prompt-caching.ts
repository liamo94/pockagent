import type {
  LanguageModelV4,
  LanguageModelV4Message,
  LanguageModelV4Prompt,
  SharedV4ProviderOptions,
} from '@ai-sdk/provider'
import { wrapLanguageModel } from 'ai'
import type { CacheTtl } from '@shared/settings'
import type { RequestLabel } from '@shared/types'

/**
 * Prompt caching: a long chat resends the same beginning on every turn, and the provider can keep
 * what it worked out from that beginning for a few minutes and charge much less to read it again.
 * Anthropic only caches up to a **breakpoint** the request marks. This marks two: the end of the
 * system prompt, and the end of the latest message, which is the beginning the next request will
 * share. See docs/concepts/prompt-caching.md.
 *
 * It's middleware, like the request recorder, and it goes outside it, so the recorder sees the
 * markers (`providerOptions.anthropic.cacheControl`) in what it records.
 */

/**
 * How long the cache keeps a chat, written out so the Wire tab shows it: 5 minutes, or an hour
 * (Settings → Chat). A 5-minute write costs 1.25× the input price, an hour's 2×; reads cost the
 * same either way.
 */
export const cacheControl = (ttl: CacheTtl) => ({ type: 'ephemeral', ttl }) as const

export const CACHE_CONTROL = cacheControl('5m')

type CacheMark = ReturnType<typeof cacheControl>

/**
 * Only calls whose beginning another call sends again. A title or summary is a one-off, and
 * writing it to the cache would only add a quarter to its price. A replay sends a reply's chat
 * again, so on the same model it can read what that reply wrote; so does a side question (/btw),
 * whose breakpoint on its question looks back to the one the chat's last request wrote.
 */
const REPEATS: RequestLabel['kind'][] = ['reply', 'continue', 'replay', 'btw']

/** Whether another call will send this call's beginning again, so it's worth caching. */
export const repeats = (label: RequestLabel): boolean => REPEATS.includes(label.kind)

/** The model, with cache breakpoints on each call made for `label`. Unchanged for one-off calls. */
export function withCacheBreakpoints(
  model: LanguageModelV4,
  label: RequestLabel,
  ttl: CacheTtl = '5m',
): LanguageModelV4 {
  if (!repeats(label)) return model
  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: 'v4',
      transformParams: async ({ params }) => ({ ...params, prompt: markBreakpoints(params.prompt, ttl) }),
    },
  })
}

/**
 * The model, sending `options` with each call made for `label` that repeats. They're what keeps a
 * chat on one host behind a router (ProviderDefinition.sameHost): each host has its own cache, and
 * OpenRouter would otherwise send the next turn wherever it likes until it has seen one read from
 * the cache. Outside the recorder too, so Sent shows them.
 */
export function withSession(
  model: LanguageModelV4,
  label: RequestLabel,
  options: SharedV4ProviderOptions,
): LanguageModelV4 {
  if (!repeats(label)) return model
  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: 'v4',
      transformParams: async ({ params }) => {
        const merged = { ...params.providerOptions }
        for (const [provider, own] of Object.entries(options)) merged[provider] = { ...merged[provider], ...own }
        return { ...params, providerOptions: merged }
      },
    },
  })
}

/**
 * The prompt with a breakpoint on the system prompt and on the last message. Each call in the agent
 * loop gets its own, so after a round of tools the breakpoint moves to the tool results.
 */
export function markBreakpoints(prompt: LanguageModelV4Prompt, ttl: CacheTtl = '5m'): LanguageModelV4Prompt {
  // The system prompt is the system messages the prompt starts with: -1 when there's none.
  const firstMessage = prompt.findIndex((message) => message.role !== 'system')
  const systemEnd = (firstMessage === -1 ? prompt.length : firstMessage) - 1
  return prompt.map((message, i) =>
    i === systemEnd || i === prompt.length - 1 ? markMessage(message, cacheControl(ttl)) : message,
  )
}

/** `part`, or a message, with Anthropic's cache mark in its options. */
const withMark = <T extends { providerOptions?: SharedV4ProviderOptions }>(part: T, mark: CacheMark): T =>
  ({
    ...part,
    providerOptions: { ...part.providerOptions, anthropic: { ...part.providerOptions?.anthropic, cacheControl: mark } },
  }) as T

/**
 * A breakpoint at the end of `message`. A round of tools' results is one message here, but
 * OpenRouter sends each result as a message of its own and gives each the message's mark: four
 * tool calls in one step would make five breakpoints, past Anthropic's four, and a refused request.
 * So the mark goes on the last result, where @ai-sdk/anthropic puts it anyway.
 */
function markMessage(message: LanguageModelV4Message, mark: CacheMark): LanguageModelV4Message {
  if (message.role !== 'tool') return withMark(message, mark)
  const last = message.content.findLastIndex((part) => part.type === 'tool-result')
  if (last === -1) return withMark(message, mark)
  return { ...message, content: message.content.map((part, i) => (i === last ? withMark(part, mark) : part)) }
}
