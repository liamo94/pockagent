import type { ChatFilter } from './chat-filter'
import { hasTag, tagName } from './tags'
import type { AttachmentKind, Chat } from './types'

/**
 * Search filters (11.3): words in a search that narrow it rather than being searched for, like
 * Gmail's. `model:opus`, `has:image`, `after:2026-11-01`, `before:"last week"`, `on:yesterday` and
 * `#tax`. Each one narrows the search further; with nothing else typed, they list the chats that
 * pass. They work in the sidebar's search and Open chat…; the store applies them (core search).
 */

/**
 * What `has:` takes, and the attachment kinds each means. Linked chats, skills and the app aren't
 * files. `has:changes` is a chat where Claude Code or Codex changed files (12.19), no attachment.
 */
export const HAS_KINDS = {
  attachment: ['image', 'text', 'pdf', 'document', 'folder', 'audio', 'page'],
  image: ['image'],
  pdf: ['pdf'],
  file: ['text', 'document', 'audio'],
  link: ['page'],
  folder: ['folder'],
  change: [],
} as const satisfies Record<string, AttachmentKind[]>
export type HasKind = keyof typeof HAS_KINDS
const isHasKind = (word: string): word is HasKind => word in HAS_KINDS

/** The words a date can be, besides a date (2026-11-03), a month (2026-11) or a year. */
export const DATE_WORDS = ['today', 'yesterday', 'last week', 'last month'] as const

export interface SearchFilters {
  /** Words of a model's ID or provider ("opus", "openai"): a reply in the chat came from one. */
  models: string[]
  has: HasKind[]
  /** The chat's last message is at or after this, and before `before`. */
  after: number | null
  before: number | null
  tags: string[]
}

/** One filter you typed, as it's written in the search, for its chip and to take it out again. */
export interface FilterWord {
  written: string
  /** What its chip says: "Model: opus", "Has: image", "After: today". */
  label: string
}

export interface ParsedSearch {
  /** What's left to search for. */
  text: string
  filters: SearchFilters
  words: FilterWord[]
}

const startOfDay = (at: number): number => new Date(at).setHours(0, 0, 0, 0)
const addDays = (at: number, days: number): number => {
  const d = new Date(at)
  d.setDate(d.getDate() + days)
  return d.getTime()
}

/**
 * The time a date word covers, by your Mac's clock: a day, a month or a year, or "last week" and
 * "last month" as the 7 and 30 days up to and including today. Null if it isn't one.
 */
export function dateRange(word: string, now: number): { start: number; end: number } | null {
  const today = startOfDay(now)
  const w = word.toLowerCase().replace(/\s+/g, ' ')
  if (w === 'today') return { start: today, end: addDays(today, 1) }
  if (w === 'yesterday') return { start: addDays(today, -1), end: today }
  if (w === 'last week') return { start: addDays(today, -6), end: addDays(today, 1) }
  if (w === 'last month') return { start: addDays(today, -29), end: addDays(today, 1) }
  const m = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(w)
  if (!m) return null
  const [year, month, day] = [Number(m[1]), m[2] ? Number(m[2]) - 1 : null, m[3] ? Number(m[3]) : null]
  if (month !== null && (month < 0 || month > 11)) return null
  if (day !== null) {
    const start = new Date(year, month!, day).getTime()
    // 2026-02-31 isn't a day.
    if (new Date(start).getDate() !== day) return null
    return { start, end: addDays(start, 1) }
  }
  if (month !== null) return { start: new Date(year, month, 1).getTime(), end: new Date(year, month + 1, 1).getTime() }
  return { start: new Date(year, 0, 1).getTime(), end: new Date(year + 1, 0, 1).getTime() }
}

// A filter word: `key:value`, `key:"two words"`, `key:last week` (as it reads), `#tag` or `#"two words"`.
const FILTER = /^(?:(model|has|after|before|on):("[^"]*"?|last\s+(?:week|month)\b|\S+)|#("[^"]*"?|\S+))/i

/** Splits a search into the text to search for and the filters (11.3), as of `now`. */
export function parseSearch(query: string, now: number): ParsedSearch {
  const filters: SearchFilters = { models: [], has: [], after: null, before: null, tags: [] }
  const words: FilterWord[] = []
  const text: string[] = []
  let rest = query.trimStart()
  while (rest) {
    const match = FILTER.exec(rest)
    const written = match ? match[0] : /^\S+/.exec(rest)![0]
    if (!match || !apply(match, filters, words, now)) text.push(written)
    rest = rest.slice(written.length).trimStart()
  }
  return { text: text.join(' '), filters, words }
}

/** Adds one filter word, or says it isn't one (`has:nothing`, `after:soon`), so it's searched for instead. */
function apply(match: RegExpExecArray, filters: SearchFilters, words: FilterWord[], now: number): boolean {
  const written = match[0]
  if (match[3] !== undefined) {
    const tag = tagName(match[3].replace(/^"|"$/g, ''))
    if (!tag) return false
    filters.tags.push(tag)
    words.push({ written, label: `#${tag}` })
    return true
  }
  const key = match[1]!.toLowerCase()
  const value = match[2]!.replace(/^"|"$/g, '').trim()
  if (!value) return false
  if (key === 'model') {
    filters.models.push(value.toLowerCase())
    words.push({ written, label: `Model: ${value}` })
    return true
  }
  if (key === 'has') {
    const kind = value.toLowerCase().replace(/s$/, '')
    if (!isHasKind(kind)) return false
    filters.has.push(kind)
    words.push({ written, label: kind === 'change' ? 'Changed files' : `Has: ${kind}` })
    return true
  }
  const range = dateRange(value, now)
  if (!range) return false
  if (key !== 'before') filters.after = Math.max(filters.after ?? 0, range.start)
  const end = key === 'on' ? range.end : key === 'before' ? range.start : null
  if (end !== null) filters.before = Math.min(filters.before ?? Infinity, end)
  words.push({ written, label: `${key === 'on' ? 'On' : key === 'after' ? 'After' : 'Before'}: ${value}` })
  return true
}

/**
 * Whether a chat passes the filters the window can check itself, for the chats it finds by their
 * folder or tags (8.7, 11.2) beside the store's matches. Never with a model or attachment filter,
 * which only the store's search can check.
 */
export function passesHere(chat: Pick<Chat, 'tags' | 'lastActiveAt'>, f: SearchFilters): boolean {
  if (f.models.length > 0 || f.has.length > 0) return false
  return (
    f.tags.every((t) => hasTag(chat, t)) &&
    (f.after === null || chat.lastActiveAt >= f.after) &&
    (f.before === null || chat.lastActiveAt < f.before)
  )
}

/** The search without one of its filters, for its chip's ×. */
export function withoutFilter(query: string, word: FilterWord): string {
  const at = query.indexOf(word.written)
  if (at === -1) return query
  return `${query.slice(0, at)}${query.slice(at + word.written.length)}`.replace(/\s{2,}/g, ' ').trim()
}

/**
 * The search with a filter added at the end, as the filter menu and ⌘K's suggestions type it, in
 * quotes when it's more than a word (`after:"last week"`, `#"travel plans"`).
 */
export function withFilter(query: string, word: string): string {
  const quoted = word.replace(/^(\w+:|#)(.* .*)$/, '$1"$2"')
  return `${query.trimEnd()} ${quoted}`.trimStart() + ' '
}

/**
 * The search the store runs for a list filtered to a tag (8.7, 11.2), or to chats that changed
 * files (12.19): with that as a filter too, so the search's limits count only those chats. A
 * project, a folder or No folder the window checks itself.
 */
export const searchIn = (query: string, filter: ChatFilter | null): string =>
  !query.trim()
    ? query
    : filter?.kind === 'tag'
      ? withFilter(query, `#${filter.name}`)
      : filter?.kind === 'changed'
        ? withFilter(query, 'has:changes')
        : query

/**
 * What can finish the filter word you're typing at the end of the search, for ⌘K's suggestions:
 * after `has:`, the kinds; after `after:`, `before:` or `on:`, the date words; after `model:`, the
 * `models` given; after `#`, the `tags`. Empty when the last word isn't one being typed.
 */
export function filterSuggestions(query: string, models: string[], tags: string[]): string[] {
  const last = /(?:^|\s)((model|has|after|before|on):(\S*)|#(\S*))$/i.exec(query)
  if (!last) return []
  const [, , key, typed = '', tag] = last
  // A quote opening a value of more than a word isn't part of it.
  const starts = (option: string, part: string): boolean =>
    option.toLowerCase().startsWith(part.replace(/^"/, '').toLowerCase())
  if (tag !== undefined) return tags.filter((t) => starts(t, tag)).map((t) => `#${t}`)
  const k = key!.toLowerCase()
  const options = k === 'has' ? Object.keys(HAS_KINDS) : k === 'model' ? models : DATE_WORDS
  return options.filter((o) => starts(o, typed) && o.toLowerCase() !== typed.toLowerCase()).map((o) => `${k}:${o}`)
}

/** `query` with its last, half-typed filter word swapped for `word` (a suggestion picked). */
export function finishFilter(query: string, word: string): string {
  const start = query.search(/\S*$/)
  return withFilter(query.slice(0, start), word)
}
