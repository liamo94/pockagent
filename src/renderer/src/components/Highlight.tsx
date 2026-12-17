/**
 * Renders a search snippet, where the match is wrapped in [[ ]]. A match cut short at the snippet's
 * edge carries its "…" inside the marks; it's drawn outside them, so only words are highlighted (12.11).
 */
export function Highlight({ snippet }: { snippet: string }) {
  return (
    <>
      {snippet.split(/(\[\[.*?\]\])/g).map((part, i) => {
        if (!part.startsWith('[[')) return part
        const [, before, words, after] = /^(…?)(.*?)(…?)$/s.exec(part.slice(2, -2))!
        return (
          <span key={i}>
            {before}
            {/* Bold, as a title's match is in ⌘K (Matched), not a pink fill (the review of Liam's list). */}
            <mark className="bg-transparent font-semibold text-foreground">{words}</mark>
            {after}
          </span>
        )
      })}
    </>
  )
}
