/** Renders a search snippet, where the match is wrapped in [[ ]]. */
export function Highlight({ snippet }: { snippet: string }) {
  return (
    <>
      {snippet.split(/(\[\[.*?\]\])/g).map((part, i) =>
        part.startsWith('[[') ? (
          <mark key={i} className="rounded-sm bg-brand/25 text-inherit">
            {part.slice(2, -2)}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  )
}
