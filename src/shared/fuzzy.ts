/**
 * Fuzzy matching for ⌘K. Each word you type has to match the text somewhere, in any order, so
 * "chat new" finds "New chat". A word matches as a whole (best at the start of a word) or as
 * letters in order that start at a word, like "nwc" for "New chat".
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

function wordScore(word: string, text: string): number | null {
  const at = text.indexOf(word)
  if (at === 0) return 4
  if (at > 0) return isWordStart(text, at) ? 3 : 2
  return inOrder(word, text) ? 1 : null
}

/** How well `query` matches `text`: higher is better, 0 for an empty query, null for no match. */
export function fuzzyScore(query: string, text: string): number | null {
  const target = text.toLowerCase()
  let total = 0
  for (const word of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    const score = wordScore(word, target)
    if (score === null) return null
    total += score
  }
  return total
}

/** The items that match, best first. Equal matches keep their order, so an empty query changes nothing. */
export function fuzzySort<T>(items: T[], query: string, text: (item: T) => string): T[] {
  return items
    .map((item) => ({ item, score: fuzzyScore(query, text(item)) }))
    .filter((match): match is { item: T; score: number } => match.score !== null)
    .sort((a, b) => b.score - a.score)
    .map((match) => match.item)
}
