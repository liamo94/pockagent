import type { UsageEntry } from './types'
import { formatCost, totalUsage } from './usage-display'

/**
 * A spending limit: a daily or monthly amount, added up from the usage log (core/ai/usage-meter.ts),
 * that warns as you near it and when you pass it. Past it (14.4), background tasks and scheduled
 * prompts stop and a send asks first, until you keep going or the period ends. Only money actually
 * charged counts, and only models that charge stop: calls on a plan (Claude Code) and local models
 * cost nothing extra. See docs/concepts/tokens-and-cost.md.
 */

export type SpendingPeriod = 'day' | 'month'

export interface SpendingLimit {
  /** In USD. */
  amount: number
  per: SpendingPeriod
}

/** The share of the limit that warns you're nearing it. */
export const NEAR_SPENDING = 0.8

export interface Spending {
  limit: SpendingLimit
  /** What the priced calls in this day or month cost, in USD. */
  spent: number
  /** `spent` as a share of the limit. */
  share: number
  level: 'ok' | 'near' | 'over'
  /** For one key's own limit (8.16a), its name: "Anthropic · Work". */
  key?: string
}

/** When this day or month started, in local time. */
export function periodStart(per: SpendingPeriod, now = Date.now()): number {
  const date = new Date(now)
  return per === 'day'
    ? new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
    : new Date(date.getFullYear(), date.getMonth(), 1).getTime()
}

/**
 * Names this day or month under this limit, so each warning goes once a period: "month:10:2026-12".
 * Changing the amount starts over, so a new limit warns again.
 */
export function periodKey(limit: SpendingLimit, now = Date.now()): string {
  const date = new Date(now)
  const month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
  const period = limit.per === 'day' ? `${month}-${String(date.getDate()).padStart(2, '0')}` : month
  return `${limit.per}:${limit.amount}:${period}`
}

/** What this day or month has spent against the limit, from the usage log's entries. */
export function spendingOf(entries: UsageEntry[], limit: SpendingLimit, now = Date.now()): Spending {
  const since = periodStart(limit.per, now)
  const spent = totalUsage(entries.filter((e) => e.at >= since).map((e) => e.usage)).cost ?? 0
  const share = spent / limit.amount
  return { limit, spent, share, level: share >= 1 ? 'over' : share >= NEAR_SPENDING ? 'near' : 'ok' }
}

/**
 * The amount typed in Settings, in dollars: "10", "$10", "1,000" or "12.50". Null when it's empty
 * (no limit). Undefined when it isn't a positive amount, so the field goes back to what it was
 * rather than turning the limit off.
 */
export function parseSpendingAmount(text: string): number | null | undefined {
  const trimmed = text
    .trim()
    .replace(/^\$\s*/, '')
    .replace(/,(?=\d{3}(\D|$))/g, '')
  if (!trimmed) return null
  const amount = /^\d*\.?\d+$/.test(trimmed) ? Number(trimmed) : NaN
  return amount > 0 ? amount : undefined
}

const period = (per: SpendingPeriod): string => (per === 'day' ? 'today' : 'this month')

/** "$3.20 of $10.00 this month". */
export const spendingLabel = ({ spent, limit }: Spending): string =>
  `${formatCost(spent)} of ${formatCost(limit.amount)} ${period(limit.per)}`

const every = (per: SpendingPeriod): string => (per === 'day' ? 'daily' : 'monthly')

/**
 * The warning in a toast's one line (Liam's list), beside Open usage: "84% of your $10.00 monthly
 * limit". The notification, with room, says it in full (spendingWarning).
 */
export function spendingToast(spending: Spending): string {
  const { spent, limit, share, key } = spending
  const whose = key ? `${key}: ` : ''
  const its = key ? 'its' : 'your'
  return spending.level === 'over'
    ? `${whose}${key ? 'past' : 'Past'} ${its} ${formatCost(limit.amount)} ${every(limit.per)} limit: ${formatCost(spent)}`
    : `${whose}${Math.floor(share * 100)}% of ${its} ${formatCost(limit.amount)} ${every(limit.per)} limit`
}

/** What stops once you're past a limit (14.4), said after the warning. */
const STOPS = 'Background tasks and scheduled prompts wait, and a send asks first.'

/** The warning, as a notification says it. */
export function spendingWarning(spending: Spending): string {
  const { spent, limit, share, key } = spending
  if (key) {
    return spending.level === 'over'
      ? `${key} has passed its ${formatCost(limit.amount)} limit ${period(limit.per)}: ${formatCost(spent)} so far. ${STOPS}`
      : `${key} has spent ${formatCost(spent)} of its ${formatCost(limit.amount)} limit ${period(limit.per)} (${Math.floor(share * 100)}%).`
  }
  return spending.level === 'over'
    ? `You’ve passed your ${formatCost(limit.amount)} limit ${period(limit.per)}: ${formatCost(spent)} so far. ${STOPS}`
    : `You’ve spent ${formatCost(spent)} of your ${formatCost(limit.amount)} limit ${period(limit.per)} (${Math.floor(share * 100)}%).`
}

/**
 * Why make_image didn't draw past a limit (14.6, Review 2 of Phase 14): its image model charges even
 * when the chat's model doesn't (a plan, a local model) or is on another key, so the send didn't ask.
 * Only raising the limit lets it draw; keeping going from the chat covers the chat's own model.
 */
export function pastLimitPictureMessage(spending: Spending): string {
  const { spent, limit, key } = spending
  const whose = key ? `${key} is past its` : 'Past your'
  return `${whose} ${formatCost(limit.amount)} ${every(limit.per)} limit (${formatCost(spent)} so far), so the picture wasn’t made. Raise the limit in Settings → Usage to make it.`
}

/**
 * Why a call waits past a limit (14.4), as a toast or a failed task says it: "Past your $10.00
 * monthly limit ($10.40 so far), so it didn't go. Keep going from the chat, or raise the limit in
 * Settings → Usage."
 */
export function pastLimitMessage(spending: Spending, stoppedPartway = false): string {
  const { spent, limit, key } = spending
  const whose = key ? `${key} is past its` : 'Past your'
  const so = stoppedPartway ? 'so the task stopped here' : 'so it didn’t go'
  return `${whose} ${formatCost(limit.amount)} ${every(limit.per)} limit (${formatCost(spent)} so far), ${so}. Keep going from the chat, or raise the limit in Settings → Usage.`
}
