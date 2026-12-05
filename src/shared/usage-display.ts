import { formatTokens } from './format'
import { costOf, formatPrice } from './pricing'
import type { TokenUsage } from './types'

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
    usage.cacheWriteTokens && `${count(usage.cacheWriteTokens)} written to it`,
  ].filter(Boolean)
  const lines = [
    `${count(usage.inputTokens)} tokens in${cached.length ? `, ${cached.join(' and ')}` : ''}`,
    `${count(usage.outputTokens)} tokens out${usage.reasoningTokens ? `, ${count(usage.reasoningTokens)} of them thinking` : ''}`,
  ]
  const cost = costOf(usage)
  if (cost !== null && usage.price) lines.push(`${formatCost(cost)} at ${formatPrice(usage.price)}`)
  else if (usage.apiCost) lines.push(`Your plan covers it. About ${formatCost(usage.apiCost)} at API prices.`)
  if (usage.estimated) lines.push('Estimated: it stopped before the provider counted it.')
  return lines.join('\n')
}

/** Every reply and summary in a chat, added up. */
export interface UsageTotal {
  inputTokens: number
  outputTokens: number
  /** What the priced replies cost, each at its own price. Null when none had a price (a plan). */
  cost: number | null
  /** What the plan's replies would have cost at API prices. */
  apiCost: number
  /** Some of it is our estimate. */
  estimated: boolean
}

export function totalUsage(usages: (TokenUsage | null)[]): UsageTotal {
  const total: UsageTotal = { inputTokens: 0, outputTokens: 0, cost: null, apiCost: 0, estimated: false }
  for (const usage of usages) {
    if (!usage) continue
    total.inputTokens += usage.inputTokens
    total.outputTokens += usage.outputTokens
    const cost = costOf(usage)
    if (cost !== null) total.cost = (total.cost ?? 0) + cost
    total.apiCost += usage.apiCost ?? 0
    total.estimated ||= !!usage.estimated
  }
  return total
}

export const totalLabel = (total: UsageTotal): string | null =>
  label(total.inputTokens + total.outputTokens, total.cost, total.estimated)

/** The lines of a chat total's tooltip. */
export function describeTotal(total: UsageTotal): string {
  const lines = [
    'This chat so far',
    `${count(total.inputTokens)} tokens in, ${count(total.outputTokens)} out`,
    'Every reply sends the whole chat again, so tokens in add up fast.',
  ]
  if (total.cost !== null) lines.splice(2, 0, `${formatCost(total.cost)}${total.estimated ? ', partly estimated' : ''}`)
  if (total.apiCost) lines.push(`Your plan covers it. About ${formatCost(total.apiCost)} at API prices.`)
  return lines.join('\n')
}
