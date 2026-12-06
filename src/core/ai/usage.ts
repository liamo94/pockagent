import type { LanguageModelV4Usage, SharedV4ProviderMetadata } from '@ai-sdk/provider'
import type { LanguageModelUsage, ProviderMetadata } from 'ai'
import type { ModelPrice, TokenUsage } from '@shared/types'
import type { ModelContext } from './context/build-context'
import { estimateTokens, estimateTextTokens } from './context/estimate-tokens'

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

/** One model call's usage, from the AI SDK's shape to ours. */
export function fromSdkUsage(usage: LanguageModelUsage, metadata?: ProviderMetadata): TokenUsage {
  const apiCost = metadata?.[PLAN_METADATA]?.apiCost
  return sumUsage(NO_USAGE, {
    inputTokens: usage.inputTokens ?? 0,
    outputTokens: usage.outputTokens ?? 0,
    reasoningTokens: usage.outputTokenDetails?.reasoningTokens,
    cachedInputTokens: usage.inputTokenDetails?.cacheReadTokens,
    cacheWriteTokens: usage.inputTokenDetails?.cacheWriteTokens,
    contextTokens: usage.inputTokens,
    ...(typeof apiCost === 'number' ? { apiCost } : {}),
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
    contextTokens: usage.inputTokens.total,
    ...(typeof apiCost === 'number' ? { apiCost } : {}),
  })
}

/**
 * Both counts added up, e.g. the steps of one run, or a reply written in two goes. Both are from
 * the same model, so the newer price stands for both. `b` is the newer, so its call's size is the
 * chat's size now; an estimate has none.
 */
export function sumUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  const reasoning = (a.reasoningTokens ?? 0) + (b.reasoningTokens ?? 0)
  const cached = (a.cachedInputTokens ?? 0) + (b.cachedInputTokens ?? 0)
  const cacheWrite = (a.cacheWriteTokens ?? 0) + (b.cacheWriteTokens ?? 0)
  const price = b.price ?? a.price
  const apiCost = (a.apiCost ?? 0) + (b.apiCost ?? 0)
  const context = b.contextTokens
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    ...(reasoning ? { reasoningTokens: reasoning } : {}),
    ...(cached ? { cachedInputTokens: cached } : {}),
    ...(cacheWrite ? { cacheWriteTokens: cacheWrite } : {}),
    ...(a.estimated || b.estimated ? { estimated: true } : {}),
    ...(price ? { price } : {}),
    ...(apiCost ? { apiCost } : {}),
    ...(context ? { contextTokens: context } : {}),
  }
}

/**
 * A guess at what a model call that broke off used: everything it was sent, and the text and
 * thinking that arrived before it stopped. The provider charged for both but never said how much,
 * because it counts a call when it finishes. Thinking the provider hides isn't counted, so it runs
 * low.
 */
export function estimateUsage(sent: ModelContext, written: string): TokenUsage {
  return { inputTokens: estimateTokens(sent), outputTokens: estimateTextTokens(written), estimated: true }
}

/** The usage with the model's price saved on it, so its cost doesn't change when the price does. */
export const withPrice = (usage: TokenUsage, price: ModelPrice | undefined): TokenUsage =>
  price ? { ...usage, price } : usage
