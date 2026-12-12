import { providerKind } from './accounts'
import { sameModel } from './model-ref'
import { priceAt } from './pricing'
import type { CacheTtl } from './settings'
import type { Chat, Message, ModelPrice, ModelRef } from './types'

/**
 * Coming back to a long chat (6.20): opening a chat sends nothing, but the first message after a
 * pause is the expensive one. The prompt cache has expired, so the whole chat is read at full price
 * again, or for Anthropic written to the cache again at more than that. These say when a chat's
 * cache has gone cold and what the next message will cost. See docs/concepts/prompt-caching.md.
 */

/** A chat this big (tokens) gets the note when its cache has gone cold. */
export const COLD_NOTE_FROM = 20_000

/** OpenAI caches by itself for 5 to 10 minutes of quiet, and doesn't say which. */
const OPENAI_CACHE_MS = 10 * 60_000

/** OpenRouter's Claude: its `anthropic/…` models, which cache as they do on an Anthropic key (7.9). */
export const isRouterClaude = (modelId: string): boolean => modelId.startsWith('anthropic/')

/**
 * Whether the model caches as Anthropic's API does: up to the breakpoints pockagent marks, for as
 * long as the Prompt cache setting says, writing at more than the input price.
 */
export const cachesLikeAnthropic = ({ providerId, modelId }: ModelRef): boolean =>
  providerKind(providerId) === 'anthropic' || (providerKind(providerId) === 'openrouter' && isRouterClaude(modelId))

/**
 * How long a model keeps a chat cached after its last request, or null when we don't say: Claude
 * Code (your plan pays, and it caches for an hour on its own), local models, and models whose cache
 * we don't follow (OpenRouter's others).
 */
export function cacheLasts(model: ModelRef, ttl: CacheTtl): number | null {
  if (cachesLikeAnthropic(model)) return ttl === '1h' ? 60 * 60_000 : 5 * 60_000
  if (providerKind(model.providerId) === 'openai') return OPENAI_CACHE_MS
  return null
}

/**
 * Whether the chat's cache is warm, and until when, from its last reply on the chat's model (the
 * cache is per model). A summary since that reply changes the start of the request, so the chat is
 * cold from then. Cold with `since: null` when no reply on this model has been sent, such as after
 * switching model. Null for a provider whose cache we don't follow.
 */
export type CacheWarmth = { warm: true; until: number } | { warm: false; since: number | null }

export function cacheWarmth(chat: Chat, messages: Message[], ttl: CacheTtl, now = Date.now()): CacheWarmth | null {
  const lasts = cacheLasts(chat.model, ttl)
  if (lasts === null) return null
  // The cache's clock starts with the request, which is when the reply was made.
  const at = messages.findLastIndex((m) => m.role === 'assistant' && sameModel(m.model, chat.model))
  const last = messages[at]
  if (!last) return { warm: false, since: null }
  const compacted = messages.slice(at).findLast((m) => m.role === 'summary')
  if (compacted) return { warm: false, since: compacted.createdAt }
  const until = last.createdAt + lasts
  return until > now ? { warm: true, until } : { warm: false, since: until }
}

/**
 * What sending `tokens` again costs, cold and warm. Claude writes a cold chat to the cache at its
 * write price (twice input for an hour); OpenAI reads it at the full input price. Warm, both read it
 * from the cache. A long chat is at its tier's price (7.23). Null without a price.
 */
export function nextMessageCost(
  model: ModelRef,
  tokens: number,
  listed: ModelPrice | undefined,
  ttl: CacheTtl,
): { cold: number; warm: number } | null {
  if (!listed) return null
  const price = priceAt(listed, tokens)
  const write = cachesLikeAnthropic(model)
    ? ttl === '1h'
      ? (price.cacheWriteHour ?? price.input * 2)
      : (price.cacheWrite ?? price.input)
    : price.input
  return { cold: (tokens * write) / 1_000_000, warm: (tokens * (price.cacheRead ?? price.input)) / 1_000_000 }
}

/** "Warm for 42 more minutes", "Cold: …", for Chat info. */
export function warmthLabel(warmth: CacheWarmth, now = Date.now()): string {
  if (!warmth.warm) return 'Cold'
  const minutes = Math.max(1, Math.round((warmth.until - now) / 60_000))
  return `Warm for ${minutes} more minute${minutes === 1 ? '' : 's'}`
}
