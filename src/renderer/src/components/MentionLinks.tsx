import { useLayoutEffect, useRef } from 'react'
import { FolderIcon, MessagesSquareIcon } from 'lucide-react'
import { pathAndLines } from '@shared/linked-lines'
import { FileIcon } from './FileIcon'
import { cn } from '@/lib/utils'

export interface MentionLink {
  kind: 'file' | 'folder' | 'chat'
  /** What ⌘-click does: Quick Look for a file, picking files for a folder, opening a chat. */
  onOpen?: () => void
  /** What it does, for VoiceOver: "Quick Look it". */
  label: string
  /** Still being made, like a linked chat's summary: drawn faint until it's ready. */
  waiting?: boolean
}

/**
 * The composer's text drawn over the text box, with each file, folder or chat an `@` mention
 * attached as a link with its icon, as T3 Code has, in place of a chip (Liam's list). A text box can't hold an
 * icon, so its own text goes see-through and this draws the same text, wrapped the same, on top;
 * typing, clicks, the caret and ⌘Z stay the text box's. The icon sits where the `@` is, so every
 * letter stays where the text box has it: an `@` is about 0.9em wide, so a 0.8em icon at its right,
 * 0.17em in, leaves a gap before the name and reaches a little into the space before it.
 */
export function MentionLinks({
  pieces,
  links,
  input,
}: {
  /** The text, split at the links (shared/folders.ts, splitMentions). */
  pieces: { text: string; mention?: string }[]
  links: Map<string, MentionLink>
  input: () => HTMLTextAreaElement | null
}) {
  const layer = useRef<HTMLDivElement>(null)
  // Scrolls with the text box, which scrolls past 200 pt, and wraps as narrow as it does while its
  // scrollbar takes room (styles.css).
  useLayoutEffect(() => {
    const box = input()
    const drawn = layer.current
    if (!box || !drawn) return
    const scrollbar = box.offsetWidth - box.clientWidth
    drawn.style.paddingRight = `${parseFloat(getComputedStyle(box).paddingRight) + scrollbar}px`
    drawn.scrollTop = box.scrollTop
  })
  useLayoutEffect(() => {
    const box = input()
    if (!box) return
    const follow = (): void => {
      if (layer.current) layer.current.scrollTop = box.scrollTop
    }
    box.addEventListener('scroll', follow)
    return () => box.removeEventListener('scroll', follow)
  }, [input])
  return (
    <div
      ref={layer}
      aria-hidden
      className="message-font pointer-events-none absolute inset-0 overflow-hidden px-3.5 pt-3 pb-1 text-md break-words whitespace-pre-wrap"
    >
      {pieces.map((piece, i) => {
        const link = piece.mention === undefined ? undefined : links.get(piece.mention)
        if (!link) return piece.text
        return (
          // Blue, as T3 Code's are: a red underline read as spelling's (Liam's list).
          <span key={i} className={cn('text-mention', link.waiting && 'animate-pulse opacity-60')}>
            <span className="relative">
              <span className="invisible">@</span>
              {link.kind === 'chat' ? (
                <MessagesSquareIcon className="absolute top-1/2 right-[0.17em] size-[0.8em] -translate-y-1/2 text-muted-foreground" />
              ) : link.kind === 'folder' ? (
                <FolderIcon className="absolute top-1/2 right-[0.17em] size-[0.8em] -translate-y-1/2 text-muted-foreground" />
              ) : (
                <FileIcon
                  // Lines of a file (`@src/app.ts:30-40`) take the file's icon.
                  path={pathAndLines(piece.mention!)?.path ?? piece.mention!}
                  className="absolute top-1/2 right-[0.17em] size-[0.8em] -translate-y-1/2"
                />
              )}
            </span>
            {piece.text.slice(1)}
          </span>
        )
      })}
      {/* A last empty line the text box shows. */}
      {pieces.at(-1)?.text.endsWith('\n') && ' '}
    </div>
  )
}
