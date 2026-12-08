import type { ModelPrice, TokenUsage } from './types'

export type CostTier = 'Cheap' | 'Mid' | 'Pricey' | 'Very expensive'

/**
 * A rough label from the output price (USD per million tokens), which is what dominates a chat
 * bill. Cheap covers Haiku, mini and nano models; Very expensive is the Pro tier.
 */
export function costTier(price: ModelPrice): CostTier {
  if (price.output <= 6) return 'Cheap'
  if (price.output <= 20) return 'Mid'
  if (price.output <= 60) return 'Pricey'
  return 'Very expensive'
}

/** "$1 in · $5 out per million tokens", or "$0.0045 a minute of audio" for a transcription model. */
export function formatPrice(price: ModelPrice): string {
  const usd = (n: number): string => `$${n.toLocaleString('en-US', { maximumFractionDigits: 4 })}`
  if (price.audioMinute) return `${usd(price.audioMinute)} a minute of audio`
  return `${usd(price.input)} in · ${usd(price.output)} out per million tokens`
}

/**
 * What a reply cost in USD: what the provider billed when it says (OpenRouter), else at the price
 * saved with it, or null without one (a plan, or a price models.dev doesn't know). Tokens read from or written to the prompt cache have their own prices.
 * A transcription priced by the minute is null too when nobody could tell how long the audio was.
 */
export function costOf(usage: TokenUsage): number | null {
  if (usage.billed !== undefined) return usage.billed
  const { price } = usage
  if (!price) return null
  if (price.audioMinute && usage.audioSeconds === undefined) return null
  const read = usage.cachedInputTokens ?? 0
  const written = usage.cacheWriteTokens ?? 0
  const writtenForAnHour = Math.min(written, usage.cacheWriteHourTokens ?? 0)
  const uncached = Math.max(0, usage.inputTokens - read - written)
  const total =
    uncached * price.input +
    read * (price.cacheRead ?? price.input) +
    (written - writtenForAnHour) * (price.cacheWrite ?? price.input) +
    writtenForAnHour * (price.cacheWriteHour ?? price.input * 2) +
    usage.outputTokens * price.output
  return total / 1_000_000 + ((usage.audioSeconds ?? 0) / 60) * (price.audioMinute ?? 0)
}
