import { Fragment, useRef, useState } from 'react'
import { ArchiveIcon, ChevronRightIcon, MoreHorizontalIcon, SearchIcon, SettingsIcon } from 'lucide-react'
import { toast } from 'sonner'
import { isBusy, STATUS_LABELS } from '@shared/chat-status'
import type { Chat } from '@shared/types'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useSearch } from '@/hooks/useSearch'
import { api } from '@/lib/api'
import { groupByDate, timeAgo } from '@/lib/format'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { Highlight } from './Highlight'
import { StatusDot } from './StatusDot'

/** One chat in the list. Search results pass the matching text (if it wasn't the title) as `snippet`. */
function ChatRow({
  chat,
  searching = false,
  snippet = null,
}: {
  chat: Chat
  searching?: boolean
  snippet?: string | null
}) {
  const status = useStore((s) => s.statuses[chat.id])
  const current = useStore((s) => s.currentChatId === chat.id)
  const openChat = useStore((s) => s.openChat)
  const archive = useStore((s) => s.archive)
  const [renaming, setRenaming] = useState(false)
  const [draft, setDraft] = useState('')
  const renameInput = useRef<HTMLInputElement>(null)

  const saveRename = (): void => {
    setRenaming(false)
    if (draft.trim()) void api.chats.rename(chat.id, draft)
  }

  return (
    <div
      title={isBusy(status) ? STATUS_LABELS[status.type] : timeAgo(chat.lastActiveAt)}
      onClick={() => void openChat(chat.id)}
      className={cn(
        'group flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted',
        current && 'bg-accent text-accent-foreground hover:bg-accent',
      )}
    >
      <div className="min-w-0 flex-1">
        {renaming ? (
          <input
            ref={renameInput}
            value={draft}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={saveRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) saveRename()
              if (e.key === 'Escape') {
                e.stopPropagation()
                setRenaming(false)
              }
            }}
            className="w-full rounded border bg-card px-1 text-xs outline-none"
          />
        ) : (
          <div className="truncate text-xs font-medium">{chat.title}</div>
        )}
        {snippet && (
          <div className="truncate text-[11px] text-muted-foreground">
            <Highlight snippet={snippet} />
          </div>
        )}
      </div>
      {searching && chat.archivedAt && <ArchiveIcon aria-label="Archived" className="size-3 text-muted-foreground" />}
      <StatusDot status={status} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Chat options"
            onClick={(e) => e.stopPropagation()}
            className="rounded p-0.5 text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-background data-[state=open]:opacity-100"
          >
            <MoreHorizontalIcon className="size-3.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          onClick={(e) => e.stopPropagation()}
          // The menu gives focus back to ⋯ as it closes, which would leave the rename box unfocused.
          onCloseAutoFocus={(e) => {
            if (!renaming) return
            e.preventDefault()
            renameInput.current?.select()
          }}
        >
          <DropdownMenuItem
            onSelect={() => {
              setDraft(chat.title)
              setRenaming(true)
            }}
          >
            Rename
          </DropdownMenuItem>
          {chat.archivedAt ? (
            <DropdownMenuItem onSelect={() => void api.chats.unarchive(chat.id)}>Unarchive</DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => archive(chat)}>Archive</DropdownMenuItem>
          )}
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => {
              void api.chats.delete(chat.id)
              if (current) void openChat(null)
              toast(`Deleted “${chat.title}”`, {
                action: { label: 'Undo', onClick: () => void api.chats.restore(chat.id) },
              })
            }}
          >
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/** The chat list shown when the window is expanded. Archived chats fold away at the bottom. */
export function Sidebar() {
  const chats = useStore((s) => s.chats)
  const [query, setQuery] = useState('')
  const results = useSearch(query)
  const [showArchived, setShowArchived] = useState(false)

  const listed = chats.filter((c) => !c.archivedAt)
  const archived = chats.filter((c) => c.archivedAt)
  // Search results include archived chats; a result for a chat that's just been deleted is skipped.
  const found = (results ?? []).flatMap((r) => {
    const chat = chats.find((c) => c.id === r.chatId)
    return chat ? [{ chat, snippet: r.snippet }] : []
  })
  // Date headings, keyed by the first chat under each. Search results are by relevance, so none there.
  const headings = new Map(results ? [] : groupByDate(listed).map((g) => [g.items[0]!.id, g.label]))

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r bg-sidebar">
      <div className="p-2">
        <div className="flex items-center gap-1.5 rounded-md border bg-card px-2">
          <SearchIcon className="size-3.5 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chats"
            className="h-7 w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground"
          />
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-2 pb-2">
        {results ? (
          <>
            {found.length === 0 && <p className="px-2 py-4 text-center text-xs text-muted-foreground">No matches</p>}
            {found.map(({ chat, snippet }) => (
              <ChatRow key={chat.id} chat={chat} searching snippet={snippet} />
            ))}
          </>
        ) : (
          <>
            {listed.length === 0 && <p className="px-2 py-4 text-center text-xs text-muted-foreground">No chats yet</p>}
            {listed.map((chat) => (
              <Fragment key={chat.id}>
                {headings.get(chat.id) && (
                  <div className="px-2 pt-3 pb-1 text-[11px] font-medium text-muted-foreground first:pt-1">
                    {headings.get(chat.id)}
                  </div>
                )}
                <ChatRow chat={chat} />
              </Fragment>
            ))}
            {archived.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setShowArchived(!showArchived)}
                  className="flex w-full items-center gap-1 px-2 pt-3 pb-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                >
                  <ChevronRightIcon className={cn('size-3 transition-transform', showArchived && 'rotate-90')} />
                  Archived ({archived.length})
                </button>
                {showArchived && archived.map((chat) => <ChatRow key={chat.id} chat={chat} />)}
              </>
            )}
          </>
        )}
      </div>
      <button
        type="button"
        onClick={() => useStore.setState({ view: 'settings' })}
        className="flex items-center gap-2 border-t px-4 py-2.5 text-xs text-muted-foreground hover:text-foreground"
      >
        <SettingsIcon className="size-3.5" /> Settings
      </button>
    </aside>
  )
}
