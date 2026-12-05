import type { LanguageModelUsage } from 'ai'
import type { ModelPrice, TokenUsage } from '@shared/types'
import type { ModelContext } from './context/build-context'
import { estimateTokens, estimateTextTokens } from './context/estimate-tokens'

/**
 * Token usage: how many tokens a reply read and wrote, as the provider counted them. A run can
 * make several model calls (one per step of the agent loop), so their usage is added up. See
 * docs/concepts/tokens-and-cost.md.
 */

export const NO_USAGE: TokenUsage = { inputTokens: 0, outputTokens: 0 }

/** One model call's usage, from the AI SDK's shape to ours. */
export function fromSdkUsage(usage: LanguageModelUsage): TokenUsage {
  return sumUsage(NO_USAGE, {
    inputTokens: usage.inputTokens ?? 0,
    outputTokens: usage.outputTokens ?? 0,
    reasoningTokens: usage.outputTokenDetails?.reasoningTokens,
    cachedInputTokens: usage.inputTokenDetails?.cacheReadTokens,
    cacheWriteTokens: usage.inputTokenDetails?.cacheWriteTokens,
  })
}

/**
 * Both counts added up, e.g. the steps of one run, or a reply written in two goes. Both are from
 * the same model, so the newer price stands for both.
 */
export function sumUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  const reasoning = (a.reasoningTokens ?? 0) + (b.reasoningTokens ?? 0)
  const cached = (a.cachedInputTokens ?? 0) + (b.cachedInputTokens ?? 0)
  const cacheWrite = (a.cacheWriteTokens ?? 0) + (b.cacheWriteTokens ?? 0)
  const price = b.price ?? a.price
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    ...(reasoning ? { reasoningTokens: reasoning } : {}),
    ...(cached ? { cachedInputTokens: cached } : {}),
    ...(cacheWrite ? { cacheWriteTokens: cacheWrite } : {}),
    ...(a.estimated || b.estimated ? { estimated: true } : {}),
    ...(price ? { price } : {}),
  }
}

/**
 * A guess at what a reply that broke off used: everything it was sent, and the text and thinking
 * that arrived before it stopped. The provider charged for both but never said how much, because
 * it counts a reply when it finishes. Thinking the provider hides isn't counted, so it runs low.
 */
export function estimateUsage(sent: ModelContext, written: string): TokenUsage {
  return { inputTokens: estimateTokens(sent), outputTokens: estimateTextTokens(written), estimated: true }
}

/** The usage with the model's price saved on it, so its cost doesn't change when the price does. */
export const withPrice = (usage: TokenUsage, price: ModelPrice | undefined): TokenUsage =>
  price ? { ...usage, price } : usage
