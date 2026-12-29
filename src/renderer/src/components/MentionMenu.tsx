import { useEffect, useRef, useState } from 'react'
import { FolderClockIcon, FolderIcon, MessagesSquareIcon } from 'lucide-react'
import { mentionAt, mentionFor, replaceMention } from '@shared/folders'
import type { MentionItem } from '@shared/types'
import { FileIcon } from './FileIcon'
import { api } from '@/lib/api'
import { useFilesOf } from '@/lib/folders'
import { cn } from '@/lib/utils'

/** A key pressed in the composer, as the menu reads it (ComposerEditor.tsx's `ComposerKey`). */
interface MenuKey {
  key: string
  shiftKey: boolean
  altKey: boolean
  metaKey: boolean
  ctrlKey: boolean
  preventDefault(): void
}

/**
 * The `@` menu (8.2): typing `@` at the start of a word lists files and folders from the chat's
 * folder (core/folders/mention-search.ts), narrowing as you type, then other folders you've used
 * as projects, so "like @pockagent" points at one, then other chats. ↩ attaches the one picked, as
 * a space after a typed `@path` does; Tab writes its path in, going into a folder; Esc closes it.
 * Nothing attaches unless you pick, so `@liam` as a name costs one Esc or a space.
 */
export function useMentionMenu({
  text,
  caret,
  chatId,
  setText,
  attach,
  linkChat,
}: {
  text: string
  caret: number | null
  chatId: string | null
  /** Puts new text in the draft and the caret where it says. */
  setText: (text: string, caret: number) => void
  /** Attaches what's at a path, as a typed `@path` does. */
  attach: (path: string) => void
  /** Links another chat into the draft (8.4), written in the text as `@title`. */
  linkChat: (chatId: string, title: string) => void
}) {
  const at = caret === null ? null : mentionAt(text, caret)
  // In the chat's own worktree (15.1): the first `@` makes it, if it's wanted and not made yet.
  const from = useFilesOf(chatId, at !== null)
  // Which chat it was found for too: the list leaves that chat out, so another chat's would offer this one.
  const [found, setFound] = useState<{
    query: string
    from: string | null
    chatId: string | null
    items: MentionItem[]
  }>({ query: '', from: null, chatId: null, items: [] })
  const [index, setIndex] = useState(0)
  // The `@` Esc closed the menu on, so it stays closed until you start another.
  const [closedAt, setClosedAt] = useState<number | null>(null)
  const query = at?.query ?? null
  useEffect(() => {
    if (query === null) return
    let current = true
    void api.folders.mentions(query, from, { chatId }).then(
      (items) => current && setFound({ query, from, chatId, items }),
      // An empty list, so ↩ doesn't wait on it.
      () => current && setFound({ query, from, chatId, items: [] }),
    )
    return () => {
      current = false
    }
  }, [query, from, chatId])
  // What was found for an earlier key stays until this one's comes, so the menu doesn't flicker,
  // but ↩ and Tab wait for it: they'd pick from the old list.
  const items = at && at.start !== closedAt && found.from === from && found.chatId === chatId ? found.items : []
  const picked = items[Math.min(index, items.length - 1)]
  const stale = found.query !== query

  const write = (item: MentionItem, attaching: boolean): void => {
    if (!at || caret === null) return
    // A chat is linked either way, as `@Its title` in place of what you typed, drawn as a link.
    if (item.chat) {
      const space = /^\s/.test(text.slice(caret)) ? '' : ' '
      const replaced = replaceMention(text, at.start, caret, `@${item.name}${space}`)
      setText(replaced.text, replaced.caret + (space ? 0 : 1))
      setIndex(0)
      return linkChat(item.chat.id, item.name)
    }
    const written = attaching ? mentionFor(item.path) : mentionFor(item.dir ? `${item.path}/` : item.path)
    // Attaching ends the mention with a space, unless one follows already.
    const space = attaching && !/^\s/.test(text.slice(caret)) ? ' ' : ''
    const replaced = replaceMention(text, at.start, caret, written + space)
    setText(replaced.text, replaced.caret + (attaching && !space ? 1 : 0))
    setIndex(0)
    if (attaching) attach(written.slice(1).replace(/^"|"$/g, ''))
  }

  /** Handles a key while the menu is open. True if it was the menu's. */
  const onKey = (e: MenuKey): boolean => {
    if (items.length === 0 || e.metaKey || e.altKey || e.ctrlKey) return false
    const move = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (move) setIndex((items.indexOf(picked!) + move + items.length) % items.length)
    else if (e.key === 'Enter' && !e.shiftKey) {
      if (!stale) write(picked!, true)
    } else if (e.key === 'Tab' && !e.shiftKey) {
      if (!stale) write(picked!, false)
    } else if (e.key === 'Escape') setClosedAt(at!.start)
    else return false
    e.preventDefault()
    return true
  }

  return {
    open: items.length > 0,
    items,
    picked,
    onKey,
    pick: (item: MentionItem) => write(item, true),
    hover: setIndex,
    /** Starts the picked entry at the top whenever what's typed changes. */
    reset: () => setIndex(0),
  }
}

export const mentionOptionId = (index: number): string => `mention-${index}`

/** The `@` menu above the composer. The text box keeps the keyboard; a click picks without taking it. */
export function MentionMenu({
  items,
  picked,
  onPick,
  onHover,
}: {
  items: MentionItem[]
  picked: MentionItem | undefined
  onPick: (item: MentionItem) => void
  onHover: (index: number) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  const pickedIndex = picked ? items.indexOf(picked) : -1
  useEffect(() => {
    if (pickedIndex >= 0)
      list.current?.querySelector(`#${mentionOptionId(pickedIndex)}`)?.scrollIntoView({ block: 'nearest' })
  }, [pickedIndex])
  return (
    <div
      ref={list}
      id="mention-menu"
      role="listbox"
      aria-label="Files, folders, projects and chats"
      className="absolute right-0 bottom-full left-0 mb-2 max-h-64 origin-bottom animate-in overflow-y-auto rounded-xl border bg-popover p-1 shadow-lg fade-in-0 zoom-in-95 slide-in-from-bottom-1"
    >
      {items.map((item, index) => (
        <div
          key={item.chat ? `chat:${item.chat.id}` : `${item.where}/${item.path}`}
          id={mentionOptionId(index)}
          role="option"
          aria-selected={item === picked}
          onMouseDown={(e) => {
            e.preventDefault()
            onPick(item)
          }}
          onMouseMove={() => onHover(index)}
          className={cn(
            'flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm',
            item === picked && 'bg-accent',
          )}
        >
          {item.chat ? (
            <MessagesSquareIcon className="size-4 shrink-0 text-muted-foreground" />
          ) : item.project ? (
            <FolderClockIcon aria-label="Project" className="size-4 shrink-0 text-muted-foreground" />
          ) : item.dir ? (
            <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
          ) : (
            <FileIcon path={item.path} />
          )}
          <span className="shrink-0 font-medium">{item.name}</span>
          <span className="truncate text-xs text-muted-foreground">{item.where}</span>
        </div>
      ))}
    </div>
  )
}
