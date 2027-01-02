import { sameModel } from './model-ref'
import { providerKind } from './accounts'
import { costOf, outputCostOf } from './pricing'
import type { Chat, ModelRef, ProviderId, RequestLabel, UsageEntry } from './types'
import { totalUsage, type UsageTotal } from './usage-display'

/**
 * The usage dashboard's numbers: the usage log (every model call, core/ai/usage-meter.ts) added up
 * for a stretch of time, by day or month, by model, by provider (each key its own, 8.16a) and by
 * what each call was for. See
 * docs/concepts/tokens-and-cost.md.
 */

export type UsageRange = 'month' | '30-days' | '12-months'

export const USAGE_RANGES: Record<UsageRange, string> = {
  month: 'This month',
  '30-days': 'Last 30 days',
  '12-months': 'Last 12 months',
}

/** One bar: a day, or a month for the 12 months. */
export interface UsageBucket {
  start: number
  /** Cost of the priced calls in it, in USD. */
  cost: number
  /** Of `cost`, what the models wrote (12.24): each bar shows it apart from what was sent. */
  outputCost: number
  tokens: number
  inputTokens: number
  outputTokens: number
  calls: number
}

export interface UsageReport {
  /** The calls in the range, for adding up another way (costByChat). */
  entries: UsageEntry[]
  total: UsageTotal
  calls: number
  buckets: UsageBucket[]
  /** What the bars show: money when anything was priced, else tokens (all on a plan). */
  measure: 'cost' | 'tokens'
  byModel: { model: ModelRef; calls: number; total: UsageTotal }[]
  /** By provider, where each API key is one of its own: "Anthropic · Work" (8.16a). */
  byProvider: { providerId: ProviderId; calls: number; total: UsageTotal }[]
  byKind: { kind: RequestLabel['kind']; calls: number; total: UsageTotal }[]
}

const startOfDay = (time: number): number => new Date(time).setHours(0, 0, 0, 0)
const startOfMonth = (time: number): number => {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth(), 1).getTime()
}
const addDays = (time: number, days: number): number => {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime()
}
const addMonths = (time: number, months: number): number => {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth() + months, 1).getTime()
}

/** Where the range starts, in local time. */
export function rangeStart(range: UsageRange, now = Date.now()): number {
  if (range === 'month') return startOfMonth(now)
  if (range === '30-days') return addDays(startOfDay(now), -29)
  return addMonths(startOfMonth(now), -11)
}

export function usageReport(entries: UsageEntry[], range: UsageRange, now = Date.now()): UsageReport {
  const from = rangeStart(range, now)
  const shown = entries.filter((e) => e.at >= from && e.at <= now)
  const monthly = range === '12-months'
  const bucketOf = monthly ? startOfMonth : startOfDay
  const next = monthly ? (t: number) => addMonths(t, 1) : (t: number) => addDays(t, 1)

  // Every day (or month) in the range gets a bar, empty ones too, so gaps show as gaps.
  const buckets = new Map<number, UsageBucket>()
  for (let t = from; t <= now; t = next(t))
    buckets.set(t, { start: t, cost: 0, outputCost: 0, tokens: 0, inputTokens: 0, outputTokens: 0, calls: 0 })
  for (const entry of shown) {
    const bucket = buckets.get(bucketOf(entry.at))
    if (!bucket) continue
    bucket.cost += costOf(entry.usage) ?? 0
    bucket.outputCost += outputCostOf(entry.usage) ?? 0
    bucket.inputTokens += entry.usage.inputTokens
    bucket.outputTokens += entry.usage.outputTokens
    bucket.tokens += entry.usage.inputTokens + entry.usage.outputTokens
    bucket.calls++
  }

  const total = totalUsage(shown.map((e) => e.usage))
  return {
    entries: shown,
    total,
    calls: shown.length,
    buckets: [...buckets.values()],
    measure: total.cost !== null ? 'cost' : 'tokens',
    byModel: groupBy(shown, (e) => e.model, sameModel).map(([model, group]) => ({
      model,
      calls: group.length,
      total: totalUsage(group.map((e) => e.usage)),
    })),
    byProvider: groupBy(
      shown,
      (e) => e.model.providerId,
      (a, b) => a === b,
    ).map(([providerId, group]) => ({ providerId, calls: group.length, total: totalUsage(group.map((e) => e.usage)) })),
    byKind: groupBy(
      shown,
      (e) => e.kind,
      (a, b) => a === b,
    ).map(([kind, group]) => ({ kind, calls: group.length, total: totalUsage(group.map((e) => e.usage)) })),
  }
}

/**
 * Why nothing in the report has a price (12.24), for the dashboard, which then drops its Cost
 * column: Mock is free, a plan covers its calls, and the rest have no known price.
 */
export function whyNoCost(report: Pick<UsageReport, 'byProvider'>): string {
  const reasons = new Set<string>()
  for (const { providerId, total } of report.byProvider) {
    if (providerKind(providerId) === 'mock') reasons.add('Mock is free')
    else if (total.apiCost > 0) reasons.add('your plan covers these calls')
    else reasons.add('models on this Mac, and ones with no known price, cost nothing here')
  }
  const said = [...reasons].join('; ')
  return said.charAt(0).toUpperCase() + said.slice(1) + '.'
}

/** One row of cost by chat (11.5): a chat you can open, or the spending of chats that are gone. */
export type ChatCost = { calls: number; total: UsageTotal } & (
  { kind: 'chat'; chatId: string } | { kind: 'temporary' } | { kind: 'deleted' }
)

/**
 * The chat a call counts under in cost by chat: the chat itself while it's there, or for a worker
 * (hand_off), the chat that handed off to it; null for a chat that's gone.
 */
export function chatOwner(chats: Pick<Chat, 'id' | 'handOff' | 'startedFrom'>[]): (chatId: string) => string | null {
  const byId = new Map(chats.map((c) => [c.id, c]))
  return (chatId) => {
    const chat = byId.get(chatId)
    if (!chat) return null
    if (!chat.handOff) return chat.id
    return chat.startedFrom && byId.has(chat.startedFrom) ? chat.startedFrom : null
  }
}

/**
 * What each chat cost (11.5), biggest spend first (most tokens when on a plan), as the dashboard's
 * other tables. A chat that's still there (`ownerOf`) is its own row, its workers' calls included,
 * and a temporary chat you kept with the calls from before you kept it; the calls of temporary
 * chats that are gone make one row and those of deleted chats another, since there's no chat to
 * open. Calls in temporary chats before 11.5 weren't noted as such, so they count as deleted.
 */
export function costByChat(entries: UsageEntry[], ownerOf: (chatId: string) => string | null): ChatCost[] {
  const keyOf = (e: UsageEntry): string => ownerOf(e.chatId) ?? (e.temporary ? 'temporary' : 'deleted')
  return groupBy(entries, keyOf, (a, b) => a === b).map(([key, group]) => {
    const sum = { calls: group.length, total: totalUsage(group.map((e) => e.usage)) }
    return key === 'temporary' || key === 'deleted' ? { kind: key, ...sum } : { kind: 'chat', chatId: key, ...sum }
  })
}

/** Groups by a key, biggest spend first (then most tokens, for calls on a plan). */
function groupBy<K>(entries: UsageEntry[], key: (e: UsageEntry) => K, same: (a: K, b: K) => boolean) {
  const groups: [K, UsageEntry[]][] = []
  for (const entry of entries) {
    const k = key(entry)
    const group = groups.find(([g]) => same(g, k))
    if (group) group[1].push(entry)
    else groups.push([k, [entry]])
  }
  const weigh = (group: UsageEntry[]) => {
    const total = totalUsage(group.map((e) => e.usage))
    return [total.cost ?? 0, total.inputTokens + total.outputTokens] as const
  }
  return groups.sort(([, a], [, b]) => {
    const [costA, tokensA] = weigh(a)
    const [costB, tokensB] = weigh(b)
    return costB - costA || tokensB - tokensA
  })
}
