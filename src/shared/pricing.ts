import { formatTokens } from './format'
import type { ModelPrice, PriceTier, TokenUsage } from './types'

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

/** The tier a prompt of `promptTokens` is charged at (7.23), or null for the usual price. */
export const tierAt = (price: ModelPrice, promptTokens: number): PriceTier | null =>
  price.tiers?.findLast((t) => promptTokens > t.above) ?? null

/**
 * The price a call with a prompt of `promptTokens` is charged (7.23): the usual one, or its tier's
 * for a long prompt. A cache price the tier leaves out goes up as its input price does.
 */
export function priceAt(price: ModelPrice, promptTokens: number): ModelPrice {
  const tier = tierAt(price, promptTokens)
  if (!tier) return price
  const scale = price.input > 0 ? tier.input / price.input : 1
  const or = (own: number | undefined, base: number | undefined): { value?: number } =>
    own !== undefined ? { value: own } : base !== undefined ? { value: base * scale } : {}
  const cacheRead = or(tier.cacheRead, price.cacheRead).value
  const cacheWrite = or(tier.cacheWrite, price.cacheWrite).value
  const cacheWriteHour = or(tier.cacheWriteHour, price.cacheWriteHour).value
  return {
    input: tier.input,
    output: tier.output,
    ...(cacheRead !== undefined ? { cacheRead } : {}),
    ...(cacheWrite !== undefined ? { cacheWrite } : {}),
    ...(cacheWriteHour !== undefined ? { cacheWriteHour } : {}),
  }
}

/** "5×", "1.5×": how much a tier's price is of the usual one. */
const times = (tier: number, base: number): string => `${+(tier / base).toFixed(1)}×`

/** "5×", or "2× in, 1.5× out" when they differ. */
export function tierTimes(price: ModelPrice, tier: PriceTier): string {
  const input = times(tier.input, price.input)
  const output = times(tier.output, price.output)
  return input === output ? input : `${input} in, ${output} out`
}

/** "5× past 100K", or "2× in, 1.5× out past 272K". */
export const describeTier = (price: ModelPrice, tier: PriceTier): string =>
  `${tierTimes(price, tier)} past ${formatTokens(tier.above)}`

/**
 * "$1 in · $5 out per million tokens", with any long-prompt price after it (", 5× past 100K"), or
 * "$0.0045 a minute of audio" for a transcription model.
 */
export function formatPrice(price: ModelPrice): string {
  const usd = (n: number): string => `$${n.toLocaleString('en-US', { maximumFractionDigits: 4 })}`
  if (price.audioMinute) return `${usd(price.audioMinute)} a minute of audio`
  const tiers = price.input > 0 ? (price.tiers ?? []).map((t) => `, ${describeTier(price, t)}`).join('') : ''
  return `${usd(price.input)} in · ${usd(price.output)} out per million tokens${tiers}`
}

/**
 * How big a call's prompt was, for its tier (7.23). For several calls added up, the biggest one's:
 * their prompts together were never sent at once.
 */
export const promptSize = (usage: TokenUsage): number => usage.promptTokens ?? usage.contextTokens ?? usage.inputTokens

/**
 * What a reply cost in USD: what the provider billed when it says (OpenRouter), else at the price
 * saved with it, or null without one (a plan, or a price models.dev doesn't know). Tokens read from or written to the prompt cache have their own prices,
 * and a long prompt its tier's.
 * A transcription priced by the minute is null too when nobody could tell how long the audio was.
 */
/**
 * Of `costOf`, the part for what the model wrote, its output tokens, for the usage chart's split
 * (12.24). A bill with no price of ours is split by tokens.
 */
export function outputCostOf(usage: TokenUsage): number | null {
  const total = costOf(usage)
  if (total === null) return null
  if (!usage.price) {
    const tokens = usage.inputTokens + usage.outputTokens
    return tokens > 0 ? (total * usage.outputTokens) / tokens : 0
  }
  const output = (usage.outputTokens * priceAt(usage.price, promptSize(usage)).output) / 1_000_000
  return Math.min(total, output)
}

export function costOf(usage: TokenUsage): number | null {
  if (usage.billed !== undefined) return usage.billed
  if (!usage.price) return null
  // A long prompt is charged at a higher price, every token of the call (7.23).
  const price = priceAt(usage.price, promptSize(usage))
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
  return (
    total / 1_000_000 +
    ((usage.audioSeconds ?? 0) / 60) * (price.audioMinute ?? 0) +
    // Web searches are charged by the search, on top of the tokens their results add (9.4).
    (usage.searches ?? 0) * (price.search ?? 0) +
    // A picture from an image model priced by the picture (14.6).
    (usage.images ?? 0) * (price.image ?? 0)
  )
}
