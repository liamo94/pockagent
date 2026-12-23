import type { LanguageModelV4Usage, SharedV4ProviderMetadata } from '@ai-sdk/provider'
import type { LanguageModelUsage, ProviderMetadata } from 'ai'
import { promptSize } from '@shared/pricing'
import type { ModelPrice, TokenUsage } from '@shared/types'
import { estimateTextTokens } from './context/estimate-tokens'

/**
 * Token usage: how many tokens a reply read and wrote, as the provider counted them. A run can
 * make several model calls (one per step of the agent loop), so their usage is added up. See
 * docs/concepts/tokens-and-cost.md.
 */

export const NO_USAGE: TokenUsage = { inputTokens: 0, outputTokens: 0 }

/**
 * Where a harness on a plan puts what a call would have cost at API prices, in the finish part's
 * `providerMetadata`: `{ plan: { apiCost: 0.04 } }`. The AI SDK passes it through untouched.
 */
export const PLAN_METADATA = 'plan'

const billed = (metadata: SharedV4ProviderMetadata | ProviderMetadata | undefined): { billed?: number } => {
  const cost = billedOf(metadata)
  return cost === undefined ? {} : { billed: cost }
}

/** What OpenRouter says a call cost, in its finish part's `providerMetadata.openrouter.usage.cost`. */
function billedOf(metadata: SharedV4ProviderMetadata | ProviderMetadata | undefined): number | undefined {
  const usage = metadata?.openrouter?.usage
  const cost = usage && typeof usage === 'object' && 'cost' in usage ? usage.cost : undefined
  return typeof cost === 'number' ? cost : undefined
}

/**
 * Of the tokens written to the cache, how many went to Anthropic's 1-hour cache, which costs more:
 * its own usage splits writes by how long they last (`cache_creation`). The AI SDK passes that on
 * only in the provider's raw usage.
 */
function writtenForAnHour(raw: unknown): { cacheWriteHourTokens?: number } {
  const split = raw && typeof raw === 'object' ? (raw as { cache_creation?: unknown }).cache_creation : undefined
  const hour =
    split && typeof split === 'object'
      ? (split as { ephemeral_1h_input_tokens?: unknown }).ephemeral_1h_input_tokens
      : 0
  return typeof hour === 'number' && hour > 0 ? { cacheWriteHourTokens: hour } : {}
}

/** One model call's usage, from the AI SDK's shape to ours. */
export function fromSdkUsage(usage: LanguageModelUsage, metadata?: ProviderMetadata): TokenUsage {
  const apiCost = metadata?.[PLAN_METADATA]?.apiCost
  return sumUsage(NO_USAGE, {
    inputTokens: usage.inputTokens ?? 0,
    outputTokens: usage.outputTokens ?? 0,
    reasoningTokens: usage.outputTokenDetails?.reasoningTokens,
    cachedInputTokens: usage.inputTokenDetails?.cacheReadTokens,
    cacheWriteTokens: usage.inputTokenDetails?.cacheWriteTokens,
    ...writtenForAnHour(usage.raw),
    contextTokens: usage.inputTokens,
    ...(typeof apiCost === 'number' ? { apiCost } : {}),
    ...billed(metadata),
  })
}

/** A provider's usage, in our shape: what middleware sees. The AI SDK converts it the same way. */
export function fromProviderUsage(usage: LanguageModelV4Usage, metadata?: SharedV4ProviderMetadata): TokenUsage {
  const apiCost = metadata?.[PLAN_METADATA]?.apiCost
  return sumUsage(NO_USAGE, {
    inputTokens: usage.inputTokens.total ?? 0,
    outputTokens: usage.outputTokens.total ?? 0,
    reasoningTokens: usage.outputTokens.reasoning,
    cachedInputTokens: usage.inputTokens.cacheRead,
    cacheWriteTokens: usage.inputTokens.cacheWrite,
    ...writtenForAnHour(usage.raw),
    contextTokens: usage.inputTokens.total,
    ...(typeof apiCost === 'number' ? { apiCost } : {}),
    ...billed(metadata),
  })
}

/** What a call was billed, counting one that used nothing as free. */
const paid = (usage: TokenUsage): number | undefined =>
  usage.billed ?? (usage.inputTokens + usage.outputTokens === 0 ? 0 : undefined)

/**
 * Both counts added up, e.g. the steps of one run, or a reply written in two goes. Both are from
 * the same model, so the newer price stands for both. `b` is the newer, so its call's size is the
 * chat's size now; an estimate has none.
 */
export function sumUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  const reasoning = (a.reasoningTokens ?? 0) + (b.reasoningTokens ?? 0)
  const cached = (a.cachedInputTokens ?? 0) + (b.cachedInputTokens ?? 0)
  const cacheWrite = (a.cacheWriteTokens ?? 0) + (b.cacheWriteTokens ?? 0)
  const cacheWriteHour = (a.cacheWriteHourTokens ?? 0) + (b.cacheWriteHourTokens ?? 0)
  const price = b.price ?? a.price
  const apiCost = (a.apiCost ?? 0) + (b.apiCost ?? 0)
  // Only while every part was billed: a part without (an estimate) sends the total back to the price.
  const billed = a.billed === undefined && b.billed === undefined ? undefined : (paid(a) ?? NaN) + (paid(b) ?? NaN)
  const context = b.contextTokens
  const searches = (a.searches ?? 0) + (b.searches ?? 0)
  const images = (a.images ?? 0) + (b.images ?? 0)
  const input = a.inputTokens + b.inputTokens
  // A long prompt's price goes by each call's prompt, not the two together (7.23).
  const prompt = Math.max(promptSize(a), promptSize(b))
  return {
    inputTokens: input,
    outputTokens: a.outputTokens + b.outputTokens,
    ...(reasoning ? { reasoningTokens: reasoning } : {}),
    ...(cached ? { cachedInputTokens: cached } : {}),
    ...(cacheWrite ? { cacheWriteTokens: cacheWrite } : {}),
    ...(cacheWriteHour ? { cacheWriteHourTokens: cacheWriteHour } : {}),
    ...(a.estimated || b.estimated ? { estimated: true } : {}),
    ...(price ? { price } : {}),
    ...(apiCost ? { apiCost } : {}),
    ...(billed !== undefined && !Number.isNaN(billed) ? { billed } : {}),
    ...(context ? { contextTokens: context } : {}),
    ...(prompt < input ? { promptTokens: prompt } : {}),
    ...(searches ? { searches } : {}),
    ...(images ? { images } : {}),
  }
}

/**
 * A guess at what a model call that broke off used: `sent`, the estimate of everything it was sent,
 * and the text and thinking that arrived before it stopped. The provider charged for both but never
 * said how much, because it counts a call when it finishes. Thinking the provider hides isn't
 * counted, so it runs low. The reply's usage and the usage log both guess this way.
 */
export function estimateUsage(sent: number, written: string): TokenUsage {
  return { inputTokens: sent, outputTokens: estimateTextTokens(written), estimated: true }
}

/** The usage with the model's price saved on it, so its cost doesn't change when the price does. */
export const withPrice = (usage: TokenUsage, price: ModelPrice | undefined): TokenUsage =>
  price ? { ...usage, price } : usage

/**
 * Web searches a model call is charged for (9.4), where its provider doesn't say otherwise
 * (WebSearch.charged): one a search call, or one a query when it listed them only in its metadata.
 */
export const chargedPerCall = (calls: unknown[], queries: string[]): number => calls.length || queries.length
