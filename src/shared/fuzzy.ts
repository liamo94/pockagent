import { matchText } from 'nearmatch'

/**
 * Fuzzy matching for ⌘K. Each word you type has to match the text somewhere, in any order, so
 * "chat new" finds "New chat". A word matches through `nearmatch`: at the start of the text, the
 * start of a word, inside a word, or with a typo in a longer word ("setings"). Failing that, as
 * letters in order that start at a word, like "nwc" for "New chat", which ranks below all of those.
 */

const isWordStart = (text: string, i: number): boolean => i === 0 || !/[a-z0-9]/.test(text[i - 1]!)

/** Letters of `word` in order in `text`, starting at a word start. */
function inOrder(word: string, text: string): boolean {
  for (let start = text.indexOf(word[0]!); start >= 0; start = text.indexOf(word[0]!, start + 1)) {
    if (!isWordStart(text, start)) continue
    let at = start
    if ([...word.slice(1)].every((char) => (at = text.indexOf(char, at + 1)) >= 0)) return true
  }
  return false
}

/**
 * nearmatch scores a word 0 at the start of the text, 1 at a word's start, 2 inside a word, and
 * 3 plus the typos past that (lower is better). Turned round so higher is better, as here.
 */
const BEST = 10
/** Letters in order: below a word with two typos (nearmatch's 5). */
const LETTERS = 1

function wordScore(word: string, text: string): number | null {
  const match = matchText(text, word)
  if (match) return BEST - match.score
  // Within one line: separate fields (a label, a name, aliases) go on lines of their own, and
  // letters picked across them ("dark" from "Default … reasoning … think") match nothing anyone meant.
  return text
    .toLowerCase()
    .split('\n')
    .some((line) => inOrder(word, line))
    ? LETTERS
    : null
}

/** A query that is one of the text's lines, whole: above any match of its words alone. */
const WHOLE = BEST

/**
 * How well `query` matches `text`: higher is better, 0 for an empty query, null for no match. A
 * query that's one of the text's lines (a command's name or an alias) scores above one that only
 * matches as well word by word: "reset" is Start over's alias, above "reset zoom".
 */
export function fuzzyScore(query: string, text: string): number | null {
  let total = 0
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  for (const word of words) {
    const score = wordScore(word, text)
    if (score === null) return null
    total += score
  }
  const whole = words.join(' ')
  const lines = text.toLowerCase().split('\n')
  return whole && lines.some((line) => line.trim() === whole) ? total + WHOLE : total
}

/**
 * Whether each word of `query` matches `text` as a word does: at a word's start, inside one or
 * with a typo, but not as letters picked out in order. Across a long text, like a model's name and
 * ID, those find what nobody meant: "liam" in "Mistral Large 4 mistralai/mistral-large".
 */
export function matchesWords(query: string, text: string): boolean {
  const words = query.split(/\s+/).filter(Boolean)
  return words.length > 0 && words.every((word) => matchText(text, word) !== null)
}

/** nearmatch's score for a word found inside another word, rather than at its start or with a typo. */
const INSIDE = 2

/**
 * Whether each word of `query` starts a word in `text`, or is a typo of one: what you type when
 * you're looking for that text, rather than a letter that happens to be inside it ("e") or
 * letters picked out across it.
 */
export function startsWords(query: string, text: string): boolean {
  const words = query.split(/\s+/).filter(Boolean)
  return words.length > 0 && words.every((word) => (matchText(text, word)?.score ?? INSIDE) !== INSIDE)
}

/**
 * The items that match, best first. Equal matches go by `rank` (higher first: how often and
 * lately you picked it, shared/frecency.ts), then keep their order, so an empty query with no
 * `rank` changes nothing.
 */
export function fuzzySort<T>(items: T[], query: string, text: (item: T) => string, rank?: (item: T) => number): T[] {
  return items
    .map((item, index) => ({ item, index, score: fuzzyScore(query, text(item)), rank: rank?.(item) ?? 0 }))
    .filter((match): match is { item: T; index: number; score: number; rank: number } => match.score !== null)
    .sort((a, b) => b.score - a.score || b.rank - a.rank || a.index - b.index)
    .map((match) => match.item)
}

/** Letters of `word` in order in `text`, from a word start, as their positions; null if none. */
function inOrderAt(word: string, text: string): number[] | null {
  for (let start = text.indexOf(word[0]!); start >= 0; start = text.indexOf(word[0]!, start + 1)) {
    if (!isWordStart(text, start)) continue
    const at = [start]
    for (const char of word.slice(1)) {
      const next = text.indexOf(char, at.at(-1)! + 1)
      if (next < 0) break
      at.push(next)
    }
    if (at.length === word.length) return at
  }
  return null
}

/**
 * Where `query` matched `text`, to show the matched letters in bold (12.19): each word's run from
 * nearmatch, or the letters picked in order. Sorted, merged ranges, half-open; none for an empty
 * query or no match.
 */
export function matchRanges(query: string, text: string): [number, number][] {
  const lower = text.toLowerCase()
  const ranges: [number, number][] = []
  for (const word of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    const match = matchText(text, word)
    if (match) ranges.push(...match.ranges)
    else for (const i of inOrderAt(word, lower) ?? []) ranges.push([i, i + 1])
  }
  ranges.sort((a, b) => a[0] - b[0])
  const merged: [number, number][] = []
  for (const [start, end] of ranges) {
    const last = merged.at(-1)
    if (last && start <= last[1]) last[1] = Math.max(last[1], end)
    else merged.push([start, end])
  }
  return merged
}
