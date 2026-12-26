import { locale } from './locale'

/** Text on one line, for a preview: each run of spaces and line breaks becomes one space. */
export const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** "Anthropic, OpenAI and Gemini" */
export const listOf = (names: string[]): string => new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(names)
/** "Anthropic, OpenAI or Gemini". */
export const listOr = (names: string[]): string => new Intl.ListFormat('en-GB', { type: 'disjunction' }).format(names)

/** "an OpenAI", "a Gemini": the article for a name, going by its first letter. */
export const withArticle = (name: string): string =>
  // "an xAI key": an initial x is said "ex".
  `${/^[aeiou]/i.test(name) || /^x[A-Z]/.test(name) ? 'an' : 'a'} ${name}`

/** "12s", "1m 5s": how long something took, at least a second (12.13). */
export function formatSeconds(ms: number): string {
  const total = Math.max(1, Math.round(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  if (!minutes) return `${seconds}s`
  return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`
}

/**
 * "5s", "59s", "1m", "12m", "2h": how long a reply has been running (12.19), for the sidebar and
 * ⌘K (Liam: "1s, 2s, 3s... 59s, 1m"). Seconds for the first minute, then whole minutes, then hours.
 */
export function formatRunning(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  return `${Math.floor(seconds / 3600)}h`
}

/**
 * One `Intl.DateTimeFormat` per locale and options, made the first time they're asked for.
 * `toLocaleDateString` makes a new one on every call, about 20 µs: with 3,000 chats the sidebar's
 * date headings and rows' times spent 130 ms on it each time it drew. The same options give the
 * same text: each caller passes a date field (`month`), so `toLocaleDateString` adds no defaults.
 * A formatter keeps the time zone it was made in, so the cache starts again when the Mac's time
 * zone changes (looked at once a minute, which makes one formatter).
 */
const formats = new Map<string, Intl.DateTimeFormat>()
let zone: { name: string; at: number } | undefined

export function dateFormat(locale: string | undefined, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const now = Date.now()
  if (!zone || now - zone.at > 60_000 || now < zone.at) {
    const name = new Intl.DateTimeFormat(locale).resolvedOptions().timeZone
    if (zone && zone.name !== name) formats.clear()
    zone = { name, at: now }
  }
  const key = `${locale ?? ''} ${JSON.stringify(options)}`
  let format = formats.get(key)
  if (!format) formats.set(key, (format = new Intl.DateTimeFormat(locale, options)))
  return format
}

/** `new Date(time).toLocaleDateString(locale(), options)`, with a kept formatter. */
function localeDate(time: number, options: Intl.DateTimeFormatOptions): string {
  // A formatter throws on a date out of range, where toLocaleDateString says so.
  return Number.isNaN(new Date(time).getTime()) ? 'Invalid Date' : dateFormat(locale(), options).format(time)
}

const SHORT_DATE: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
const MONTH: Intl.DateTimeFormatOptions = { month: 'long' }
const MONTH_YEAR: Intl.DateTimeFormatOptions = { month: 'long', year: 'numeric' }

/** "5m ago", "3h ago", "Mar 4". */
export function timeAgo(time: number, now = Date.now()): string {
  const minutes = Math.floor((now - time) / 60_000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return localeDate(time, SHORT_DATE)
}

/** "now", "5m", "3h", "2d", "3w", "4mo", "2y": how long ago, short enough for the end of a sidebar row. */
export function shortAgo(time: number, now = Date.now()): string {
  const minutes = Math.floor((now - time) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d`
  if (days < 30) return `${Math.floor(days / 7)}w`
  if (days < 365) return `${Math.max(1, Math.floor(days / 30.44))}mo`
  return `${Math.floor(days / 365)}y`
}

const startOfDay = (time: number): number => new Date(time).setHours(0, 0, 0, 0)

/** "Today", "Yesterday", "Previous 7 days", "Previous 30 days", then the month ("October 2025" in other years). */
export function dateGroup(time: number, now = Date.now()): string {
  // Rounded, because a day with a clock change is 23 or 25 hours long.
  const days = Math.round((startOfDay(now) - startOfDay(time)) / 86_400_000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return 'Previous 7 days'
  if (days < 30) return 'Previous 30 days'
  const date = new Date(time)
  const thisYear = date.getFullYear() === new Date(now).getFullYear()
  return localeDate(time, thisYear ? MONTH : MONTH_YEAR)
}

/** Splits items that are already newest first into date groups, in the same order. */
export function groupByDate<T extends { lastActiveAt: number }>(items: T[], now = Date.now()) {
  const groups: { label: string; items: T[] }[] = []
  for (const item of items) {
    const label = dateGroup(item.lastActiveAt, now)
    const last = groups.at(-1)
    if (last?.label === label) last.items.push(item)
    else groups.push({ label, items: [item] })
  }
  return groups
}

/** 950 → "950", 272000 → "272K", 1050000 → "1.05M" */
export const formatTokens = (n: number): string =>
  n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(2)}M` : n >= 1000 ? `${Math.round(n / 1000)}K` : String(n)
