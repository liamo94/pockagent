import { formatTokens } from './format'
import { costOf, formatPrice, priceAt, promptSize, tierAt } from './pricing'
import type { ModelPrice, TokenUsage } from './types'

/**
 * How token usage and cost read on screen: on each reply, and added up for a chat. The counts
 * come from the provider (see docs/concepts/tokens-and-cost.md); this only words them.
 */

const count = (n: number): string => n.toLocaleString('en-US')

/** "$1.23", "$0.017", "$0.0031", "<$0.0001". Under a dollar keeps two significant figures, so small costs aren't all "$0.00". */
export function formatCost(usd: number): string {
  if (usd === 0) return '$0'
  if (usd < 0.0001) return '<$0.0001'
  const small = usd < 1
  const amount = (small ? Number(usd.toPrecision(2)) : usd).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: small ? 6 : 2,
  })
  return `$${amount}`
}

/**
 * Usage in a word or two: the cost, or the tokens on a plan, with "~" when it's partly our
 * estimate. Null for none at all: a reply that failed or was stopped before a word costs nothing.
 */
function label(tokens: number, cost: number | null, estimated: boolean): string | null {
  if (tokens === 0) return null
  const amount = cost === null ? `${formatTokens(tokens)} tokens` : formatCost(cost)
  return estimated ? `~${amount}` : amount
}

export const usageLabel = (usage: TokenUsage | null): string | null =>
  usage && label(usage.inputTokens + usage.outputTokens, costOf(usage), !!usage.estimated)

/** The lines of a reply's tooltip: tokens in and out, and what they cost. */
export function describeUsage(usage: TokenUsage): string {
  const cached = [
    usage.cachedInputTokens && `${count(usage.cachedInputTokens)} read from the cache`,
    usage.cacheWriteTokens && `${count(usage.cacheWriteTokens)} written to it${forAnHour(usage)}`,
  ].filter(Boolean)
  const lines = [
    `${count(usage.inputTokens)} tokens in${cached.length ? `, ${cached.join(' and ')}` : ''}`,
    `${count(usage.outputTokens)} tokens out${usage.reasoningTokens ? `, ${count(usage.reasoningTokens)} of them thinking` : ''}`,
  ]
  const cost = costOf(usage)
  if (cost !== null && usage.billed !== undefined) lines.push(`${formatCost(cost)}, as the provider billed it`)
  else if (cost !== null && usage.price) lines.push(`${formatCost(cost)} at ${pricedAt(usage, usage.price)}`)
  else if (usage.apiCost) lines.push(`Your plan covers it. About ${formatCost(usage.apiCost)} at API prices.`)
  if (usage.estimated) lines.push('Estimated: it stopped before the provider counted it.')
  return lines.join('\n')
}

/** The price a call was charged, and its tier for a long prompt (7.23): "the price past 100K: $0.5 in · …". */
function pricedAt(usage: TokenUsage, price: ModelPrice): string {
  const tier = tierAt(price, promptSize(usage))
  return tier
    ? `the price past ${formatTokens(tier.above)}: ${formatPrice(priceAt(price, tier.above + 1))}`
    : formatPrice({ ...price, tiers: [] })
}

/**
 * What a request did with the prompt cache, for the inspector: "10,000 read · 1,500 written", or
 * "None". Shown on every request, so one with caching can be compared with one without.
 */
export function cacheLabel(usage: TokenUsage): string {
  const read = usage.cachedInputTokens ?? 0
  const written = usage.cacheWriteTokens ?? 0
  if (!read && !written) return 'None'
  return [read && `${count(read)} read`, written && `${count(written)} written${forAnHour(usage)}`]
    .filter(Boolean)
    .join(' · ')
}

/** " for an hour" when all the writes went to the 1-hour cache, or how many did when only some. */
function forAnHour(usage: TokenUsage): string {
  const hour = usage.cacheWriteHourTokens ?? 0
  if (!hour) return ''
  return hour >= (usage.cacheWriteTokens ?? 0) ? ' for an hour' : ` (${count(hour)} for an hour)`
}

/**
 * Our estimate of a request against the provider's count, for the inspector: "9,800 · 4% low".
 * The estimate guesses about four characters a token, so it runs low on code and other languages.
 */
export function estimateLabel(estimate: number, counted: number): string {
  const off = counted ? Math.round(((estimate - counted) / counted) * 100) : 0
  return `${count(estimate)} · ${off === 0 ? 'right' : `${Math.abs(off)}% ${off > 0 ? 'high' : 'low'}`}`
}

/** "10K from cache" for a request that read from the cache, short enough for the inspector's list. */
export const cacheHitLabel = (usage: TokenUsage): string | null =>
  usage.cachedInputTokens ? `${formatTokens(usage.cachedInputTokens)} from cache` : null

/** Every reply and summary in a chat, added up. */
export interface UsageTotal {
  inputTokens: number
  /** Of `inputTokens`, read from the prompt cache. */
  cachedInputTokens: number
  /** Of `inputTokens`, written to the prompt cache. */
  cacheWriteTokens: number
  outputTokens: number
  /** Of `outputTokens`, thinking. */
  reasoningTokens: number
  /** What the priced replies cost, each at its own price. Null when none had a price (a plan). */
  cost: number | null
  /** What the plan's replies would have cost at API prices. */
  apiCost: number
  /** Replies with tokens but no price (on a plan, or a model models.dev doesn't price), left out of `cost`. */
  unpriced: number
  /** Some of it is our estimate. */
  estimated: boolean
}

export function totalUsage(usages: (TokenUsage | null)[]): UsageTotal {
  const total: UsageTotal = {
    inputTokens: 0,
    cachedInputTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    cost: null,
    apiCost: 0,
    unpriced: 0,
    estimated: false,
  }
  for (const usage of usages) {
    if (!usage) continue
    total.inputTokens += usage.inputTokens
    total.cachedInputTokens += usage.cachedInputTokens ?? 0
    total.cacheWriteTokens += usage.cacheWriteTokens ?? 0
    total.outputTokens += usage.outputTokens
    total.reasoningTokens += usage.reasoningTokens ?? 0
    const cost = costOf(usage)
    if (cost !== null) total.cost = (total.cost ?? 0) + cost
    // A transcription has no tokens, but one of unknown length still wasn't priced.
    else if (usage.inputTokens + usage.outputTokens > 0 || usage.price?.audioMinute) total.unpriced++
    total.apiCost += usage.apiCost ?? 0
    total.estimated ||= !!usage.estimated
  }
  return total
}

export const totalLabel = (total: UsageTotal): string | null =>
  label(total.inputTokens + total.outputTokens, total.cost, total.estimated)

/** The lines of a chat total's tooltip. */
export function describeTotal(total: UsageTotal): string {
  const lines = ['This chat so far', `${count(total.inputTokens)} tokens in, ${count(total.outputTokens)} out`]
  if (total.cachedInputTokens)
    lines.push(`${count(total.cachedInputTokens)} of the tokens in read from the cache, for less`)
  if (total.cost !== null) {
    lines.push(`${formatCost(total.cost)}${total.estimated ? ', partly estimated' : ''}`)
    // Only worth saying when some replies have a cost: otherwise none do, and the tokens are the total.
    if (total.unpriced) {
      const replies = total.unpriced === 1 ? '1 reply isn’t' : `${total.unpriced} replies aren’t`
      lines.push(`${replies} in the cost: on your plan, or at a price nobody knows.`)
    }
  }
  if (total.apiCost) lines.push(`Your plan covers it. About ${formatCost(total.apiCost)} at API prices.`)
  lines.push(
    'Every reply sends the whole chat again, so tokens in add up fast.',
    'Replies you regenerated or edited away aren’t counted, though they were charged.',
  )
  return lines.join('\n')
}

/**
 * The usage chart's three gridlines (12.21): even, round steps (1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6 or 8
 * times a power of ten), the top one the first at least `max`, so each says what a bar that high is
 * worth and the tallest bar nearly reaches the top (Review 2: 35K drew a scale to 60K).
 */
export function chartScale(max: number): number[] {
  if (max <= 0) return []
  const rough = max / 3
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((m) => m * power).find((s) => s * 3 >= max)!
  return [1, 2, 3].map((k) => Number((step * k).toPrecision(12)))
}
