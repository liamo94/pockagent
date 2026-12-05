/** A piece of text on the page, and which block (paragraph, list item, code block) it's in. */
export interface TextPiece {
  text: string
  block: number
}

/** Where a match starts and ends, as [piece index, offset in that piece]. The end is exclusive. */
export interface TextMatch {
  start: [number, number]
  end: [number, number]
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Finds `query` in the pieces, ignoring case, in order. A match can run across pieces in the same
 * block ("foo **bar**" is three pieces), but not from one block into the next.
 */
export function findMatches(pieces: TextPiece[], query: string): TextMatch[] {
  if (!query) return []
  const pattern = new RegExp(escapeRegExp(query), 'giu')
  const matches: TextMatch[] = []
  let first = 0
  while (first < pieces.length) {
    // One block's run of pieces, and where each starts in their joined text.
    let last = first
    while (last + 1 < pieces.length && pieces[last + 1]!.block === pieces[first]!.block) last++
    const starts: number[] = []
    let text = ''
    for (let i = first; i <= last; i++) {
      starts.push(text.length)
      text += pieces[i]!.text
    }
    /** The piece and offset for a position in the joined text; `end` keeps it in the piece before. */
    const locate = (position: number, end: boolean): [number, number] => {
      let i = starts.length - 1
      while (i > 0 && (end ? starts[i]! >= position : starts[i]! > position)) i--
      return [first + i, position - starts[i]!]
    }
    for (const match of text.matchAll(pattern)) {
      matches.push({ start: locate(match.index, false), end: locate(match.index + match[0].length, true) })
    }
    first = last + 1
  }
  return matches
}
