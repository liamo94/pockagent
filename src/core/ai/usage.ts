import type { LanguageModelUsage } from 'ai'
import type { TokenUsage } from '@shared/types'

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
  })
}

/** Both counts added up, e.g. the steps of one run, or a reply written in two goes. */
export function sumUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  const reasoning = (a.reasoningTokens ?? 0) + (b.reasoningTokens ?? 0)
  const cached = (a.cachedInputTokens ?? 0) + (b.cachedInputTokens ?? 0)
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    ...(reasoning ? { reasoningTokens: reasoning } : {}),
    ...(cached ? { cachedInputTokens: cached } : {}),
  }
}
