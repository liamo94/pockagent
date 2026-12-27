import { useEffect, useRef, useState, type DragEvent } from 'react'
import { toast } from 'sonner'
import { CircleCheckIcon, BookmarkIcon, XIcon } from 'lucide-react'
import { fuzzySort } from '@shared/fuzzy'
import { chatPlace } from '@shared/chat-filter'
import { bookmarkedChats, moveBookmark } from '@shared/recent-chats'
import type { Bookmark, Chat } from '@shared/types'
import { CommandGroup, CommandItem, CommandShortcut } from '@/components/ui/command'
import { api, reportErrors } from '@/lib/api'
import { formatShortcut, timeAgo } from '@/lib/format'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { ChatItem } from './chats'
import type { PageProps } from './pages'

/**
 * Opens a bookmark's chat at its message, on that version's branch if another is on screen, as a
 * search hit does. An image opens in Quick Look too.
 */
async function openBookmark(b: Bookmark): Promise<void> {
  const { openChat, showMessage } = useStore.getState()
  await api.messages.reveal(b.chatId, b.messageId).catch(() => {})
  await openChat(b.chatId)
  showMessage(b.messageId)
  if (b.target.kind === 'image') reportErrors(api.attachments.open({ id: b.target.id, name: b.text }, 'look'))
}

/** The rows' values, top to bottom, for keeping the highlight in place as one goes. */
const rowValues = (): string[] =>
  [...document.querySelectorAll('[cmdk-item]')].map((row) => row.getAttribute('data-value') ?? '')

/**
 * Bookmarks… (⌘B): the chats you bookmarked, in the order you put them (⌘1 to ⌘9 open the first
 * nine), then the messages and images, newest first. They took the sidebar's Pinned section's
 * place (Liam: it grew hard to manage), so the sidebar stays one list. Searched by title, words,
 * the image's name or the chat's title. With nothing typed, ⌘⌫ takes a bookmark off, with Undo
 * (with text typed it's the search box's: delete to the start); × does too, and ⌥↑ and ⌥↓, or a
 * drag, move a chat.
 */
export function BookmarksPage({ query, close, select }: PageProps) {
  const [bookmarks, setBookmarks] = useState<Bookmark[] | null>(null)
  const allChats = useStore((s) => s.chats)
  const projects = useStore((s) => s.projects)
  const goKeys = useStore((s) => s.settings?.windowShortcuts)
  // A chat being dragged, and the row it would land before (or after) as you drag over it.
  const [dragged, setDragged] = useState<string | null>(null)
  const [over, setOver] = useState<{ id: string; after: boolean } | null>(null)
  useEffect(() => {
    void api.bookmarks.list().then(setBookmarks)
  }, [])

  const chats = bookmarkedChats(allChats)
  const ids = chats.map((c) => c.id)
  const order = (next: string[]): void => {
    if (next.some((id, i) => id !== ids[i])) reportErrors(api.chats.orderPinned(next))
  }

  // The highlight goes to the row that takes the removed one's place, as Forget does in Link
  // folder…, once that row has gone: a message's at once, a chat's when the chat list comes back
  // from main, which can take more than a frame.
  const leaving = useRef<{ value: string; at: number } | null>(null)
  const keepPlace = (value: string): void => {
    leaving.current = { value, at: rowValues().indexOf(value) }
  }
  useEffect(() => {
    const left = leaving.current
    if (!left || rowValues().includes(left.value)) return
    leaving.current = null
    // A frame later, after ⌘K has highlighted its first row in place of the one that went.
    requestAnimationFrame(() => {
      const now = rowValues()
      const next = left.at < 0 ? undefined : now[Math.min(left.at, now.length - 1)]
      if (next) select?.(next)
    })
  })
  const removeChat = (chat: Chat): void => {
    keepPlace(`chat:${chat.id}`)
    useStore.getState().unbookmarkChat(chat)
  }
  const removeBookmark = (b: Bookmark): void => {
    keepPlace(`bookmark:${b.target.id}`)
    setBookmarks((all) => all && all.filter((x) => x.target.id !== b.target.id))
    reportErrors(
      api.bookmarks.set(b.target, false).then(() =>
        toast('Bookmark removed.', {
          action: {
            label: 'Undo',
            onClick: () =>
              reportErrors(
                api.bookmarks
                  .set(b.target, true)
                  .then(() => api.bookmarks.list())
                  .then(setBookmarks),
              ),
          },
        }),
      ),
    )
  }

  // While nothing's typed (a search's order isn't yours, and ⌘⌫ there clears the box), ⌘⌫ takes the
  // highlighted row's bookmark off and ⌥↑ and ⌥↓ move a chat.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const value = document.querySelector('[cmdk-item][data-selected="true"]')?.getAttribute('data-value') ?? ''
      const [, kind, id] = value.match(/^(chat|bookmark):(.*)$/) ?? []
      if (!kind || !id || query.trim()) return
      if (e.key === 'Backspace' && e.metaKey && !e.altKey && !e.shiftKey) {
        const chat = kind === 'chat' && chats.find((c) => c.id === id)
        const bookmark = kind === 'bookmark' && bookmarks?.find((b) => b.target.id === id)
        if (!chat && !bookmark) return
        e.preventDefault()
        e.stopPropagation()
        if (chat) removeChat(chat)
        else if (bookmark) removeBookmark(bookmark)
      } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.altKey && !e.metaKey && kind === 'chat') {
        e.preventDefault()
        e.stopPropagation()
        const at = ids.indexOf(id)
        const to = ids[at + (e.key === 'ArrowUp' ? -1 : 1)]
        if (at >= 0 && to) order(moveBookmark(ids, id, to, e.key === 'ArrowDown'))
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  })

  if (!bookmarks) return null
  const search = query.trim()
  const chatsShown = search ? fuzzySort(chats, search, (c) => c.title) : chats
  const shown = fuzzySort(bookmarks, query, (b) => `${b.text} ${b.chatTitle}`)
  // Dragging only while the list is yours: in your order, with nothing typed.
  const drags = !search && chats.length > 1
  const dragProps = (chat: Chat) =>
    drags
      ? {
          draggable: true,
          onDragStart: (e: DragEvent<HTMLDivElement>) => {
            e.dataTransfer.effectAllowed = 'move'
            setDragged(chat.id)
          },
          onDragEnd: () => {
            setDragged(null)
            setOver(null)
          },
          onDragOver: (e: DragEvent<HTMLDivElement>) => {
            if (!dragged) return
            e.preventDefault()
            const box = e.currentTarget.getBoundingClientRect()
            const after = e.clientY > box.top + box.height / 2
            if (over?.id !== chat.id || over.after !== after) setOver({ id: chat.id, after })
          },
          onDrop: (e: DragEvent<HTMLDivElement>) => {
            e.preventDefault()
            if (dragged && over) order(moveBookmark(ids, dragged, over.id, over.after))
            setDragged(null)
            setOver(null)
          },
        }
      : {}
  return (
    <>
      {chatsShown.length > 0 && (
        <CommandGroup heading="Chats">
          {chatsShown.map((c) => {
            const n = ids.indexOf(c.id) + 1
            const keys = n <= 9 ? goKeys?.[`go-to-chat-${n}` as const] : undefined
            return (
              <ChatItem
                key={c.id}
                chat={{
                  id: c.id,
                  title: c.title,
                  snippet: null,
                  lastActiveAt: c.lastActiveAt,
                  place: chatPlace(c, projects),
                  tags: c.tags,
                }}
                query={search}
                onSelect={() => close(() => void useStore.getState().openChat(c.id))}
                className={cn(
                  'group',
                  dragged === c.id && 'opacity-50',
                  // Where it would land: a line over the row, or under it.
                  over?.id === c.id &&
                    dragged !== c.id &&
                    (over.after ? 'shadow-[inset_0_-2px_0_var(--brand)]' : 'shadow-[inset_0_2px_0_var(--brand)]'),
                )}
                {...dragProps(c)}
              >
                {keys && <CommandShortcut>{formatShortcut(keys)}</CommandShortcut>}
                <RemoveButton keys={!search} onRemove={() => removeChat(c)} />
              </ChatItem>
            )
          })}
        </CommandGroup>
      )}
      {shown.length > 0 && (
        <CommandGroup heading="Messages">
          {shown.map((b) => (
            <CommandItem
              key={b.target.id}
              value={`bookmark:${b.target.id}`}
              onSelect={() => close(() => void openBookmark(b))}
              className="group"
            >
              {b.target.kind === 'image' ? (
                <img
                  src={`pockagent-attachment://${b.target.id}`}
                  alt=""
                  className="size-8 shrink-0 rounded-sm object-cover"
                />
              ) : (
                <BookmarkIcon />
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate">{b.text || (b.role === 'user' ? 'Your message' : 'A reply')}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {b.target.kind === 'image' ? 'Image in ' : b.role === 'user' ? 'You, in ' : ''}
                  {b.chatTitle}
                </div>
              </div>
              {b.archived && <CircleCheckIcon aria-label="Done" className="size-3 text-muted-foreground" />}
              <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(b.bookmarkedAt)}</span>
              <RemoveButton keys={!search} onRemove={() => removeBookmark(b)} />
            </CommandItem>
          ))}
        </CommandGroup>
      )}
    </>
  )
}

/** A row's ×, which takes its bookmark off; `keys` says ⌘⌫ does too (only with nothing typed). */
function RemoveButton({ keys, onRemove }: { keys: boolean; onRemove: () => void }) {
  return (
    <button
      type="button"
      // Return here would open the row (cmdk takes it), so Tab skips it: ⌘⌫ is the keyboard's way.
      tabIndex={-1}
      aria-label="Remove bookmark"
      title={keys ? 'Remove bookmark (⌘⌫)' : 'Remove bookmark'}
      onClick={(e) => {
        e.stopPropagation()
        onRemove()
      }}
      className="-mr-1 flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground opacity-0 group-hover:opacity-100 group-data-[selected=true]:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100"
    >
      <XIcon className="size-3.5" />
    </button>
  )
}
