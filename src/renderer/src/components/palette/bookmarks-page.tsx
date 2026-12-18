import { useEffect, useState } from 'react'
import { CircleCheckIcon, BookmarkIcon } from 'lucide-react'
import { fuzzySort } from '@shared/fuzzy'
import type { Bookmark } from '@shared/types'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api, reportErrors } from '@/lib/api'
import { timeAgo } from '@/lib/format'
import { useStore } from '@/lib/store'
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

/**
 * Bookmarks… (11.12): the messages and images you bookmarked, newest first, searched by their
 * words, the image's name or the chat's title. Picking one opens the chat there.
 */
export function BookmarksPage({ query, close }: PageProps) {
  const [bookmarks, setBookmarks] = useState<Bookmark[] | null>(null)
  useEffect(() => {
    void api.bookmarks.list().then(setBookmarks)
  }, [])
  if (!bookmarks) return null
  const shown = fuzzySort(bookmarks, query, (b) => `${b.text} ${b.chatTitle}`)
  return (
    <CommandGroup heading="Bookmarks">
      {shown.map((b) => (
        <CommandItem
          key={b.target.id}
          value={`bookmark:${b.target.id}`}
          onSelect={() => close(() => void openBookmark(b))}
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
        </CommandItem>
      ))}
    </CommandGroup>
  )
}
