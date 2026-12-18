import { useLayoutEffect, useRef } from 'react'
import { FolderIcon } from 'lucide-react'
import { splitMentions } from '@shared/folders'
import { FileIcon } from './FileIcon'

export interface MentionLink {
  folder: boolean
  /** What clicking it does: Quick Look for a file, picking files for a folder. */
  onOpen?: () => void
  label?: string
}

/**
 * The composer's text drawn over the text box, with each file or folder an `@` mention attached as
 * a link with its icon, as T3 Code has, in place of a chip (Liam's list). A text box can't hold an
 * icon, so its own text goes see-through and this draws the same text, wrapped the same, on top;
 * typing, the caret and ⌘Z stay the text box's. The icon sits where the `@` is, at its width, so
 * every letter stays where the text box has it.
 */
export function MentionLinks({
  text,
  links,
  input,
}: {
  text: string
  links: Map<string, MentionLink>
  input: () => HTMLTextAreaElement | null
}) {
  const layer = useRef<HTMLDivElement>(null)
  // Scrolls with the text box, which scrolls past 200 pt.
  useLayoutEffect(() => {
    const box = input()
    const drawn = layer.current
    if (!box || !drawn) return
    const follow = (): void => {
      drawn.scrollTop = box.scrollTop
    }
    follow()
    box.addEventListener('scroll', follow)
    return () => box.removeEventListener('scroll', follow)
  })
  return (
    <div
      ref={layer}
      aria-hidden
      // Over a link, the wheel still scrolls the text box.
      onWheel={(e) => {
        const box = input()
        if (box) box.scrollTop += e.deltaY
      }}
      className="message-font pointer-events-none absolute inset-0 overflow-hidden px-3.5 pt-3 pb-1 text-md break-words whitespace-pre-wrap"
    >
      {splitMentions(text, links.keys()).map((piece, i) => {
        const link = piece.mention === undefined ? undefined : links.get(piece.mention)
        if (!link) return piece.text
        return (
          <span
            key={i}
            title={link.label}
            // The text box keeps the keyboard.
            onMouseDown={(e) => e.preventDefault()}
            onClick={link.onOpen}
            // The app's links: its link colour, underlined in its brand colour (styles.css).
            className="group pointer-events-auto cursor-pointer text-link"
          >
            <span className="relative">
              <span className="invisible">@</span>
              {link.folder ? (
                <FolderIcon className="absolute top-1/2 left-1/2 size-[0.85em] -translate-x-1/2 -translate-y-1/2 text-muted-foreground" />
              ) : (
                <FileIcon
                  // Lines of a file (`@src/app.ts:30-40`) take the file's icon.
                  path={piece.mention!.replace(/:\d+(-\d+)?$/, '')}
                  className="absolute top-1/2 left-1/2 size-[0.85em] -translate-x-1/2 -translate-y-1/2"
                />
              )}
            </span>
            <span className="underline decoration-brand/70 underline-offset-2 group-hover:decoration-brand">
              {piece.text.slice(1)}
            </span>
          </span>
        )
      })}
      {/* A last empty line the text box shows. */}
      {text.endsWith('\n') && ' '}
    </div>
  )
}
