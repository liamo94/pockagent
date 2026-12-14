import { Fragment, useRef, useState } from 'react'
import {
  ArchiveIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  MoreHorizontalIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  TimerIcon,
  XIcon,
} from 'lucide-react'
import {
  chatPlace,
  filterChoices,
  filterKey,
  filterName,
  inFilter,
  placeMatches,
  type ChatFilter,
} from '@shared/chat-filter'
import { isBusy, statusLabel } from '@shared/chat-status'
import { movePinned, pinnedChats, sidebarOrder } from '@shared/recent-chats'
import { parseSearch, passesHere, searchIn } from '@shared/search-filters'
import { sameTag } from '@shared/tags'
import type { Chat } from '@shared/types'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useInlineEdit } from '@/hooks/useInlineEdit'
import { useSearch } from '@/hooks/useSearch'
import { api, reportErrors } from '@/lib/api'
import { runCommand } from '@/lib/commands'
import { groupByDate, timeAgo } from '@/lib/format'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { FilterIcon } from './FilterIcon'
import { Highlight } from './Highlight'
import { FilterChips, FilterMenu } from './SearchFilters'
import { InlineEdit } from './InlineEdit'
import { StatusDot } from './StatusDot'

/**
 * One chat in the list. Search results pass the matching text (if it wasn't the title) as
 * `snippet`. `place` is its project's or folder's name (8.7), left off while the list is filtered,
 * and its tags follow (11.2), apart from the one the list is filtered to.
 * A pinned chat's row has `move`, to move it up or down the Pinned section (11.1) from its menu,
 * and drags, apart from while it's being renamed, so the mouse can select the name's text.
 */
function ChatRow({
  chat,
  searching = false,
  snippet = null,
  place = null,
  move,
}: {
  chat: Chat
  searching?: boolean
  snippet?: string | null
  place?: string | null
  move?: { up: (() => void) | null; down: (() => void) | null }
}) {
  const status = useStore((s) => s.statuses[chat.id])
  const current = useStore((s) => s.currentChatId === chat.id)
  const openChat = useStore((s) => s.openChat)
  const archive = useStore((s) => s.archive)
  const unarchive = useStore((s) => s.unarchive)
  const pinChat = useStore((s) => s.pinChat)
  const unpinChat = useStore((s) => s.unpinChat)
  const deleteChat = useStore((s) => s.deleteChat)
  const filter = useStore((s) => s.chatFilter)
  const tags = chat.tags.filter((t) => filter?.kind !== 'tag' || !sameTag(t, filter.name))
  const rename = useInlineEdit(chat.title, (title) => void api.chats.rename(chat.id, title))
  const renameInput = useRef<HTMLInputElement>(null)

  return (
    <div
      title={isBusy(status) ? statusLabel(status) : timeAgo(chat.lastActiveAt)}
      draggable={!!move && rename.draft === null}
      onClick={() => void openChat(chat.id)}
      className={cn(
        'group flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted',
        current && 'bg-accent text-accent-foreground hover:bg-accent',
      )}
    >
      <div className="min-w-0 flex-1">
        {rename.draft !== null ? (
          <InlineEdit
            edit={rename}
            ref={renameInput}
            onClick={(e) => e.stopPropagation()}
            className="w-full px-1 text-xs"
          />
        ) : (
          <div className="flex items-center gap-1 text-xs font-medium">
            {/* Started as a background task (9.14). */}
            {chat.task && <TimerIcon aria-label="Background task" className="size-3 shrink-0 text-muted-foreground" />}
            <span className="truncate">{chat.title}</span>
          </div>
        )}
        {snippet && (
          <div className="truncate text-[11px] text-muted-foreground">
            <Highlight snippet={snippet} />
          </div>
        )}
      </div>
      {place && rename.draft === null && (
        <span className="max-w-20 shrink-0 truncate text-[10px] text-muted-foreground">{place}</span>
      )}
      {tags.length > 0 && rename.draft === null && (
        <span className="max-w-24 shrink-0 truncate text-[10px] text-muted-foreground">
          {tags.map((t) => `#${t}`).join(' ')}
        </span>
      )}
      {searching && chat.archivedAt && <ArchiveIcon aria-label="Archived" className="size-3 text-muted-foreground" />}
      {searching && !chat.archivedAt && chat.pinned !== null && (
        <PinIcon aria-label="Pinned" className="size-3 text-muted-foreground" />
      )}
      <StatusDot status={status} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Chat options"
            onClick={(e) => e.stopPropagation()}
            className="rounded p-0.5 text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-background data-[state=open]:opacity-100"
          >
            <MoreHorizontalIcon className="size-3.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          onClick={(e) => e.stopPropagation()}
          // The menu gives focus back to ⋯ as it closes, which would leave the rename box unfocused.
          onCloseAutoFocus={(e) => {
            if (rename.draft === null) return
            e.preventDefault()
            renameInput.current?.select()
          }}
        >
          <DropdownMenuItem onSelect={rename.start}>Rename</DropdownMenuItem>
          {!chat.temporary && (
            <DropdownMenuItem
              onSelect={() => void openChat(chat.id).then(() => useStore.getState().openPalette('tags'))}
            >
              Tags…
            </DropdownMenuItem>
          )}
          {!chat.temporary && (
            <DropdownMenuItem
              onSelect={() => {
                void openChat(chat.id).then(() => useStore.getState().openPalette('continue'))
              }}
            >
              Continue on…
            </DropdownMenuItem>
          )}
          {chat.pinned !== null ? (
            <DropdownMenuItem onSelect={() => unpinChat(chat)}>Unpin</DropdownMenuItem>
          ) : (
            !chat.archivedAt && <DropdownMenuItem onSelect={() => pinChat(chat)}>Pin</DropdownMenuItem>
          )}
          {move?.up && <DropdownMenuItem onSelect={move.up}>Move up</DropdownMenuItem>}
          {move?.down && <DropdownMenuItem onSelect={move.down}>Move down</DropdownMenuItem>}
          {chat.archivedAt ? (
            <DropdownMenuItem onSelect={() => unarchive(chat)}>Unarchive</DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => archive(chat)}>Archive</DropdownMenuItem>
          )}
          <DropdownMenuItem variant="destructive" onSelect={() => deleteChat(chat)}>
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/**
 * The chat list shown when the window is expanded. Archived chats fold away at the bottom. It can
 * show one project's or folder's chats (8.7), until you clear it.
 */
export function Sidebar() {
  const allChats = useStore((s) => s.chats)
  const projects = useStore((s) => s.projects)
  const filter = useStore((s) => s.chatFilter)
  // When you last changed the search, for its date filters' "today" (11.3).
  const [search, setSearch] = useState({ query: '', at: 0 })
  const query = search.query
  const setQuery = (next: string): void => setSearch({ query: next, at: Date.now() })
  const results = useSearch(searchIn(query, filter))
  const searchBox = useRef<HTMLInputElement>(null)
  // A filter picked from the menu or taken out by its chip (11.3), with the search ready for more.
  const changeSearch = (next: string): void => {
    setQuery(next)
    searchBox.current?.focus()
  }
  const [showArchived, setShowArchived] = useState(false)

  const chats = allChats.filter((c) => inFilter(c, filter, projects))
  const placeOf = (chat: Chat): string | null => (filter ? null : chatPlace(chat, projects))
  const listed = sidebarOrder(chats)
  const pinned = pinnedChats(chats)
  const unpinned = listed.slice(pinned.length)
  const archived = chats.filter((c) => c.archivedAt && !c.temporary)
  // Search results include archived chats; a result for a chat that's just been deleted is skipped.
  const searched = (results ?? []).flatMap((r) => {
    const chat = chats.find((c) => c.id === r.chatId)
    return chat ? [{ chat, snippet: r.snippet }] : []
  })
  // Chats whose project, folder or tag matches come after (8.7, 11.2): "mangle" finds the ones in
  // ~/dev/mangle. Only by the text searched for, and only those passing its filters (11.3).
  const { text, filters } = parseSearch(query, search.at)
  const found = results
    ? [
        ...searched,
        ...listed
          .filter(
            (c) =>
              !searched.some((f) => f.chat.id === c.id) && passesHere(c, filters) && placeMatches(c, text, projects),
          )
          .map((chat) => ({ chat, snippet: null })),
      ]
    : []
  // Date headings, keyed by the first chat under each. Search results are by relevance, so none there.
  const headings = new Map(results ? [] : groupByDate(unpinned).map((g) => [g.items[0]!.id, g.label]))

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r bg-sidebar">
      <div className="flex flex-col gap-1.5 p-2">
        <FilterChip filter={filter} />
        <div className="flex items-center gap-1.5 rounded-md border bg-card px-2">
          <SearchIcon className="size-3.5 text-muted-foreground" />
          <input
            ref={searchBox}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={filter ? `Search ${filterName(filter, projects) ?? 'these'} chats` : 'Search chats'}
            className="h-7 w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground"
          />
          <FilterMenu query={query} onChange={setQuery} input={searchBox} />
        </div>
        <FilterChips query={query} at={search.at} onChange={changeSearch} />
        {filter?.kind === 'project' && <NewChatInProject projectId={filter.id} />}
      </div>
      <div className="flex-1 overflow-y-auto px-2 pb-2">
        {results ? (
          <>
            {found.length === 0 && <p className="px-2 py-4 text-center text-xs text-muted-foreground">No matches</p>}
            {found.map(({ chat, snippet }) => (
              <ChatRow key={chat.id} chat={chat} searching snippet={snippet} place={placeOf(chat)} />
            ))}
          </>
        ) : (
          <>
            {listed.length === 0 && (
              <p className="px-2 py-4 text-center text-xs text-muted-foreground">
                {filter ? 'No chats here yet' : 'No chats yet'}
              </p>
            )}
            {pinned.length > 0 && <PinnedChats chats={pinned} placeOf={placeOf} />}
            {unpinned.map((chat) => (
              <Fragment key={chat.id}>
                {headings.get(chat.id) && (
                  <div className="px-2 pt-3 pb-1 text-[11px] font-medium text-muted-foreground first:pt-1">
                    {headings.get(chat.id)}
                  </div>
                )}
                <ChatRow chat={chat} place={placeOf(chat)} />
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
                {showArchived && archived.map((chat) => <ChatRow key={chat.id} chat={chat} place={placeOf(chat)} />)}
              </>
            )}
          </>
        )}
      </div>
      <button
        type="button"
        onClick={() => runCommand('open-settings')}
        className="flex items-center gap-2 border-t px-4 py-2.5 text-xs text-muted-foreground hover:text-foreground"
      >
        <SettingsIcon className="size-3.5" /> Settings
      </button>
    </aside>
  )
}

/**
 * The Pinned section (11.1), at the top of the list in the order you put them: dragging a row
 * moves it, as do Move up and Move down in its menu.
 */
function PinnedChats({ chats, placeOf }: { chats: Chat[]; placeOf: (chat: Chat) => string | null }) {
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<{ id: string; after: boolean } | null>(null)
  const ids = chats.map((c) => c.id)
  const order = (next: string[]): void => {
    if (next.some((id, i) => id !== ids[i])) reportErrors(api.chats.orderPinned(next))
  }
  const stop = (): void => {
    setDragging(null)
    setOver(null)
  }
  return (
    <>
      <div className="px-2 pt-1 pb-1 text-[11px] font-medium text-muted-foreground">Pinned</div>
      {chats.map((chat, i) => (
        <div
          key={chat.id}
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move'
            setDragging(chat.id)
          }}
          onDragOver={(e) => {
            if (!dragging) return
            e.preventDefault()
            const box = e.currentTarget.getBoundingClientRect()
            setOver({ id: chat.id, after: e.clientY > box.top + box.height / 2 })
          }}
          onDrop={(e) => {
            e.preventDefault()
            if (dragging && over) order(movePinned(ids, dragging, over.id, over.after))
            stop()
          }}
          onDragEnd={stop}
          className={cn(
            'relative',
            dragging === chat.id && 'opacity-50',
            over?.id === chat.id &&
              dragging !== chat.id &&
              (over.after
                ? 'after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:bg-teal'
                : 'after:absolute after:inset-x-2 after:-top-px after:h-0.5 after:bg-teal'),
          )}
        >
          <ChatRow
            chat={chat}
            place={placeOf(chat)}
            move={{
              up: i > 0 ? () => order(movePinned(ids, chat.id, ids[i - 1]!, false)) : null,
              down: i < ids.length - 1 ? () => order(movePinned(ids, chat.id, ids[i + 1]!, true)) : null,
            }}
          />
        </div>
      ))}
      <div className="mx-2 mt-2 border-b" />
    </>
  )
}

/**
 * The sidebar's filter (8.7): "All chats", or a project, folder or tag (11.2), picked from your
 * projects, the folders chats are linked to and your tags. × goes back to all.
 */
function FilterChip({ filter }: { filter: ChatFilter | null }) {
  const chats = useStore((s) => s.chats)
  const projects = useStore((s) => s.projects)
  const home = useStore((s) => s.home)
  const setChatFilter = useStore((s) => s.setChatFilter)
  const choices = filterChoices(chats, projects, home)
  if (!filter && choices.length === 0) return null
  // A project since deleted shows as gone until you clear it.
  const name = filter ? (filterName(filter, projects) ?? 'A project you deleted') : 'All chats'
  return (
    <div className="flex items-center gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Showing ${name}`}
            className={cn(
              'flex min-w-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] hover:bg-muted',
              filter ? 'border-teal/50 text-foreground' : 'text-muted-foreground',
            )}
          >
            <FilterIcon filter={filter} className="size-3 shrink-0" />
            <span className="truncate">{name}</span>
            <ChevronDownIcon className="size-3 shrink-0" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-[60vh] w-64 overflow-y-auto">
          <DropdownMenuItem onSelect={() => setChatFilter(null)}>All chats</DropdownMenuItem>
          {choices.map((choice) => (
            <DropdownMenuItem
              key={filterKey(choice.filter)}
              onSelect={() => setChatFilter(choice.filter)}
              title={choice.where}
            >
              <FilterIcon filter={choice.filter} />
              <span className="min-w-0 flex-1 truncate">{choice.name}</span>
              <span className="text-xs text-muted-foreground">{choice.chats}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {filter && (
        <button
          type="button"
          aria-label="Show all chats"
          onClick={() => setChatFilter(null)}
          className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <XIcon className="size-3" />
        </button>
      )}
    </div>
  )
}

/** While the sidebar shows a project's chats: a new one there, with its defaults (8.6). */
function NewChatInProject({ projectId }: { projectId: string }) {
  const project = useStore((s) => s.projects.find((p) => p.id === projectId))
  const newChatInProject = useStore((s) => s.newChatInProject)
  if (!project) return null
  return (
    <button
      type="button"
      onClick={() => void newChatInProject(project.id)}
      className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
    >
      <PlusIcon className="size-3.5" />
      <span className="truncate">New chat in {project.name}</span>
    </button>
  )
}
