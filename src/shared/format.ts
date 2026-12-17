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
 * "0:42", "1:12", "1:02:05": how long something has been running, as a clock (12.19), for a
 * running reply in the sidebar and ⌘K.
 */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = String(total % 60).padStart(2, '0')
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`
}

/** "5m ago", "3h ago", "Mar 4". */
export function timeAgo(time: number, now = Date.now()): string {
  const minutes = Math.floor((now - time) / 60_000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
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
  return date.toLocaleDateString(undefined, thisYear ? { month: 'long' } : { month: 'long', year: 'numeric' })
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
