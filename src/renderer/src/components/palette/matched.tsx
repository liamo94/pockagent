import { matchRanges } from '@shared/fuzzy'

/**
 * `text` with the letters `query` matched in bold (12.19), as Raycast and Linear show them: the
 * weight only, so a highlighted row keeps its colour. Search snippets keep their own highlight.
 */
export function Matched({ text, query }: { text: string; query: string }) {
  const ranges = matchRanges(query, text)
  if (ranges.length === 0) return <>{text}</>
  const parts = []
  let at = 0
  for (const [start, end] of ranges) {
    if (start > at) parts.push(text.slice(at, start))
    parts.push(
      <span key={start} className="font-semibold">
        {text.slice(start, end)}
      </span>,
    )
    at = end
  }
  if (at < text.length) parts.push(text.slice(at))
  // One span, so a row that lays out its children (a command's) keeps the text together.
  return <span>{parts}</span>
}
