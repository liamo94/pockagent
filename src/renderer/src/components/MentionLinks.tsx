import { useEffect, useLayoutEffect, useRef, useState } from 'react'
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
  /** The link under the pointer while ⌘ is held: what a click opens, so it shows as a link does. */
  const [hot, setHot] = useState<number | null>(null)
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
  // ⌘ over a link gives the pointer and an underline, as in an editor. Without ⌘ a click puts the
  // caret there, so the text box keeps its own cursor. The links are drawn under the pointer's
  // reach (pointer-events: none), so where they are is checked by their boxes.
  useEffect(() => {
    const box = input()
    if (!box) return
    let point: { x: number; y: number } | null = null
    let meta = false
    const update = (): void => {
      let over: number | null = null
      if (meta && point) {
        for (const link of layer.current?.querySelectorAll<HTMLElement>('[data-link]') ?? []) {
          const inside = [...link.getClientRects()].some(
            (r) => point!.x >= r.left && point!.x <= r.right && point!.y >= r.top && point!.y <= r.bottom,
          )
          if (inside) over = Number(link.dataset.link)
        }
      }
      box.style.cursor = over === null ? '' : 'pointer'
      setHot(over)
    }
    const move = (e: MouseEvent): void => {
      point = { x: e.clientX, y: e.clientY }
      meta = e.metaKey
      update()
    }
    const leave = (): void => {
      point = null
      update()
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Meta' || meta === e.metaKey) return
      meta = e.metaKey
      update()
    }
    // ⌘-Tab away lets go of ⌘ where this can't hear it.
    const blur = (): void => {
      meta = false
      update()
    }
    box.addEventListener('mousemove', move)
    box.addEventListener('mouseleave', leave)
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', key)
    window.addEventListener('blur', blur)
    return () => {
      box.removeEventListener('mousemove', move)
      box.removeEventListener('mouseleave', leave)
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', key)
      window.removeEventListener('blur', blur)
      box.style.cursor = ''
    }
  }, [input])
  return (
    <div
      ref={layer}
      aria-hidden
      className="message-font pointer-events-none absolute inset-0 overflow-hidden px-4 pt-3.5 pb-1.5 text-md break-words whitespace-pre-wrap"
    >
      {pieces.map((piece, i) => {
        const link = piece.mention === undefined ? undefined : links.get(piece.mention)
        if (!link) return piece.text
        return (
          // Blue, as T3 Code's are: a red underline read as spelling's (Liam's list).
          <span
            key={i}
            data-link={i}
            className={cn('text-mention', hot === i && 'underline', link.waiting && 'animate-pulse opacity-60')}
          >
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
