import { Fragment, useState } from 'react'
import { MoreHorizontalIcon, SearchIcon, SettingsIcon } from 'lucide-react'
import { toast } from 'sonner'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useSearch } from '@/hooks/useSearch'
import { api } from '@/lib/api'
import { groupByDate, timeAgo } from '@/lib/format'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { Highlight } from './Highlight'
import { StatusDot } from './StatusDot'

/** The chat list shown when the window is expanded. */
export function Sidebar() {
  const chats = useStore((s) => s.chats)
  const statuses = useStore((s) => s.statuses)
  const currentChatId = useStore((s) => s.currentChatId)
  const openChat = useStore((s) => s.openChat)
  const [query, setQuery] = useState('')
  const results = useSearch(query)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [draft, setDraft] = useState('')

  const rows = results
    ? results.map((r) => ({ id: r.chatId, title: r.title, snippet: r.snippet, lastActiveAt: r.lastActiveAt }))
    : chats.map((c) => ({ id: c.id, title: c.title, snippet: null, lastActiveAt: c.lastActiveAt }))
  // Date headings, keyed by the first chat under each. Search results are by relevance, so none there.
  const headings = new Map(results ? [] : groupByDate(rows).map((g) => [g.items[0]!.id, g.label]))

  const saveRename = (id: string): void => {
    setRenaming(null)
    if (draft.trim()) void api.chats.rename(id, draft)
  }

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
        {rows.length === 0 && (
          <p className="px-2 py-4 text-center text-xs text-muted-foreground">{query ? 'No matches' : 'No chats yet'}</p>
        )}
        {rows.map((row) => (
          <Fragment key={row.id}>
            {headings.get(row.id) && (
              <div className="px-2 pt-3 pb-1 text-[11px] font-medium text-muted-foreground first:pt-1">
                {headings.get(row.id)}
              </div>
            )}
            <div
              title={timeAgo(row.lastActiveAt)}
              onClick={() => void openChat(row.id)}
              className={cn(
                'group flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted',
                row.id === currentChatId && 'bg-accent text-accent-foreground hover:bg-accent',
              )}
            >
              <div className="min-w-0 flex-1">
                {renaming === row.id ? (
                  <input
                    autoFocus
                    value={draft}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={() => saveRename(row.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) saveRename(row.id)
                      if (e.key === 'Escape') {
                        e.stopPropagation()
                        setRenaming(null)
                      }
                    }}
                    className="w-full rounded border bg-card px-1 text-xs outline-none"
                  />
                ) : (
                  <div className="truncate text-xs font-medium">{row.title}</div>
                )}
                {row.snippet && (
                  <div className="truncate text-[11px] text-muted-foreground">
                    <Highlight snippet={row.snippet} />
                  </div>
                )}
              </div>
              <StatusDot status={statuses[row.id]} />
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
                <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                  <DropdownMenuItem
                    onSelect={() => {
                      setDraft(row.title)
                      setRenaming(row.id)
                    }}
                  >
                    Rename
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => {
                      void api.chats.delete(row.id)
                      if (row.id === currentChatId) void openChat(null)
                      toast(`Deleted “${row.title}”`, {
                        action: { label: 'Undo', onClick: () => void api.chats.restore(row.id) },
                      })
                    }}
                  >
                    Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </Fragment>
        ))}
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
