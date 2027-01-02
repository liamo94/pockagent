import { useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { BookmarkIcon, BotIcon, CircleCheckIcon, FolderIcon, FunnelIcon, MessageSquareIcon } from 'lucide-react'
import {
  chatPlace,
  filterChoices,
  filterKey,
  filterName,
  inFilter,
  placeMatches,
  type Place,
} from '@shared/chat-filter'
import { isBusy } from '@shared/chat-status'
import { pickKey } from '@shared/frecency'
import { fuzzySort } from '@shared/fuzzy'
import type { SearchResult } from '@shared/types'
import { bookmarksFirst, isListed } from '@shared/recent-chats'
import { filterSuggestions, finishFilter, parseSearch, passesHere, searchIn } from '@shared/search-filters'
import { allTags, sameTag } from '@shared/tags'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { useSearch } from '@/hooks/useSearch'
import { api, reportErrors } from '@/lib/api'
import { shortAgo, timeAgo } from '@/lib/format'
import { linkChat } from '@/lib/link-chat'
import { useChatStatus, useStore } from '@/lib/store'
import { FilterIcon } from '../FilterIcon'
import { TagPill } from '../TagPill'
import { Highlight } from '../Highlight'
import { StatusLabel } from '../ChatActivity'
import { StatusDot } from '../StatusDot'
import { WaitDot, WaitLabel } from '../ChatWait'
import { useChatWait } from '@/lib/chat-wait'
import { Matched } from './matched'
import type { PageProps } from './pages'
import { usePickRank } from './picks'
import { RunningTime } from '../RunningTime'
import { locale } from '@shared/locale'
import { isWorker, subagentModelName, unlisted, type RunningWorker } from '@shared/hand-offs'
import { formatCost, totalUsage } from '@shared/usage-display'
import { formatTokens } from '@shared/format'
import { chatWait } from '@shared/waiting'
import { Button } from '@/components/ui/button'

/** How many chats the top level shows. */
const TOP_LEVEL_CHATS = 5
/**
 * How many "Open chat…" lists before you type. Rendering every row costs about 0.1 ms a chat in
 * cmdk, on opening and on each key, so 5,000 chats took 440 ms to open and 80 ms a key; past this
 * the rest are a search away.
 */
const PAGE_CHATS = 200

interface ChatRow {
  id: string
  title: string
  snippet: string | null
  /** The message a search hit is from, to show its branch and select it. */
  messageId?: string | null
  lastActiveAt: number
  archived?: boolean
  bookmarked?: boolean
  /** Its project's or folder's name (8.7). */
  place?: Place | null
  /** Its tags (11.2), apart from the one the list is filtered to. */
  tags?: string[]
}

/** Opens a chat, or a search hit's message in it, on its own branch if that isn't the one on screen. */
async function openRow(row: ChatRow): Promise<void> {
  const { openChat, showMessage, addPick } = useStore.getState()
  addPick(pickKey.chat(row.id))
  if (row.messageId) await api.messages.reveal(row.id, row.messageId).catch(() => {})
  await openChat(row.id)
  if (row.messageId) showMessage(row.messageId)
}

/**
 * Search results with the chats you open most from ⌘K first within each kind of match: title
 * matches, then message matches, then archived chats, each in the order search returns them.
 */
function byPicks(results: SearchResult[], rank: (key: string) => number): SearchResult[] {
  const kind = (r: SearchResult): number => (r.archived ? 2 : r.snippet ? 1 : 0)
  return results
    .map((r, index) => ({ r, index, rank: rank(pickKey.chat(r.chatId)) }))
    .sort((a, b) => kind(a.r) - kind(b.r) || b.rank - a.rank || a.index - b.index)
    .map(({ r }) => r)
}

/**
 * Chats matching the search (titles and messages), else the newest: a few at the top level, all
 * of them on the "Open chat…" page (`all`), bookmarked chats first there, in Bookmarks' order.
 */
export function ChatList({
  query,
  close,
  all = false,
  onPick = openRow,
  leaveOut,
  filtered = false,
}: PageProps & {
  all?: boolean
  /** What picking a chat does, if not opening it. */
  onPick?: (row: ChatRow) => void | Promise<void>
  /** A chat not to list, like the one a link would go into. */
  leaveOut?: string | null
  /** Only the chats of the sidebar's project or folder (8.7). */
  filtered?: boolean
}) {
  const allChats = useStore((s) => s.chats)
  const projects = useStore((s) => s.projects)
  const filter = useStore((s) => (filtered ? s.chatFilter : null))
  const rank = usePickRank()
  const results = useSearch(searchIn(query, filter))
  // Filters (11.3) are the store's to apply; the chats found by folder or tag go by the text.
  const [openedAt] = useState(Date.now)
  const parsed = parseSearch(query, openedAt)
  const chats = allChats.filter((c) => inFilter(c, filter, projects))
  const placeOf = (id: string): Place | null => {
    const chat = !filter && chats.find((c) => c.id === id)
    return chat ? chatPlace(chat, projects) : null
  }
  const isBookmarked = (id: string): boolean => chats.some((c) => c.id === id && c.pinned !== null)
  const tagsOf = (id: string): string[] =>
    (chats.find((c) => c.id === id)?.tags ?? []).filter((t) => filter?.kind !== 'tag' || !sameTag(t, filter.name))
  const row = (c: (typeof chats)[number]): ChatRow => ({
    id: c.id,
    title: c.title,
    snippet: null,
    lastActiveAt: c.lastActiveAt,
    bookmarked: c.pinned !== null,
    place: placeOf(c.id),
    tags: tagsOf(c.id),
  })
  const searched: ChatRow[] = (results ? byPicks(results, rank) : [])
    .filter((r) => chats.some((c) => c.id === r.chatId))
    .map((r) => ({
      id: r.chatId,
      title: r.title,
      snippet: r.snippet,
      messageId: r.messageId,
      lastActiveAt: r.lastActiveAt,
      archived: r.archived,
      bookmarked: isBookmarked(r.chatId),
      place: placeOf(r.chatId),
      tags: tagsOf(r.chatId),
    }))
  // Then the chats whose project, folder or tag matches (8.7, 11.2): "mangle" finds the ones in
  // ~/dev/mangle, "tax" the ones tagged #tax.
  const rows: ChatRow[] = results
    ? [
        ...searched,
        ...chats
          .filter(
            (c) =>
              isListed(c) &&
              !searched.some((r) => r.id === c.id) &&
              passesHere(c, parsed.filters) &&
              placeMatches(c, parsed.text, projects),
          )
          .map(row),
      ]
    : (all ? bookmarksFirst(chats) : chats.filter(isListed)).map(row)
  const listed = rows.filter((r) => r.id !== leaveOut)
  const shown = listed.slice(0, all ? PAGE_CHATS : TOP_LEVEL_CHATS)
  if (shown.length === 0) return filter ? <FilteredEmpty /> : null
  const more = all ? listed.length - shown.length : 0
  return (
    <CommandGroup
      heading={
        filter
          ? `Chats in ${filterName(filter, projects) ?? 'a deleted project'}`
          : results
            ? ['Matching chats', ...parsed.words.map((w) => w.label)].join(' · ')
            : all
              ? 'Chats'
              : 'Recent chats'
      }
    >
      {shown.map((c) => (
        <ChatItem key={c.id} chat={c} query={query} onSelect={() => close(() => void onPick(c))} />
      ))}
      {more > 0 && (
        <CommandItem value="chat:more" disabled>
          Type to search {more.toLocaleString(locale())} older chats
        </CommandItem>
      )}
    </CommandGroup>
  )
}

/** Open chat…: every chat, searched, with suggestions to finish a filter you're typing (11.3). */
export const ChatPage = (props: PageProps) => (
  <>
    <FilterSuggestions {...props} />
    <ChatList {...props} all />
  </>
)

/** What can finish the filter word you're typing (`has:p` → `has:pdf`), from your models and tags. */
function FilterSuggestions({ query, setQuery }: PageProps) {
  const chats = useStore((s) => s.chats)
  const models = [...new Set(chats.filter((c) => !unlisted(c)).map((c) => c.model.modelId))]
  const tags = allTags(chats).map((t) => t.name)
  const suggestions = filterSuggestions(query, models, tags).slice(0, 8)
  if (suggestions.length === 0) return null
  return (
    <CommandGroup heading="Filters">
      {suggestions.map((word) => (
        <CommandItem key={word} value={`filter:${word}`} onSelect={() => setQuery(finishFilter(query, word))}>
          <FunnelIcon />
          <span className="truncate">{word}</span>
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

/** "Chats in folder…" (8.7), once one is picked: the chats of the sidebar's project or folder. */
export const FilteredChatsPage = (props: PageProps) => <ChatList {...props} all filtered />

function FilteredEmpty() {
  return (
    <CommandGroup heading="Chats">
      <CommandItem value="chat:none" disabled>
        No chats here yet
      </CommandItem>
    </CommandGroup>
  )
}

/**
 * ⌘K's "Chats in folder…" (8.7): your projects, then other folders chats are linked to. Picking
 * one shows the sidebar its chats too, and lists them here.
 */
export function FolderChatsPage({ query }: PageProps) {
  const chats = useStore((s) => s.chats)
  const projects = useStore((s) => s.projects)
  const home = useStore((s) => s.home)
  const choices = fuzzySort(filterChoices(chats, projects, home), query, (c) => `${c.name} ${c.where}`)
  const pick = (filter: (typeof choices)[number]['filter']): void => {
    const { setChatFilter, openPalette } = useStore.getState()
    setChatFilter(filter)
    openPalette('filtered-chats')
  }
  if (choices.length === 0) return null
  return (
    <CommandGroup heading="Chats in">
      {choices.map((c) => (
        <CommandItem
          key={filterKey(c.filter)}
          value={`folder-chats:${filterKey(c.filter)}`}
          onSelect={() => pick(c.filter)}
        >
          <FilterIcon filter={c.filter} />
          <div className="min-w-0 flex-1">
            <div className="truncate">{c.name}</div>
            <div className="truncate text-xs text-muted-foreground">{c.where}</div>
          </div>
          <span className="text-xs text-muted-foreground">
            {c.chats} chat{c.chats === 1 ? '' : 's'}
          </span>
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

/** Link a chat… (8.4): picking one links it into the chat on screen's draft, as its summary. */
export function LinkChatPage(props: PageProps) {
  const chatId = useStore((s) => s.currentChatId)
  return <ChatList {...props} all leaveOut={chatId} onPick={(row) => linkChat(row.id, chatId)} />
}

/** Chats that link here… (8.4): the chats whose messages link the one on screen in. */
export function LinkedFromPage({ query, close }: PageProps) {
  const linkedFrom = useStore((s) => (s.currentChatId ? s.linkedFrom[s.currentChatId] : undefined))
  const chats = useStore((s) => s.chats)
  const shown = fuzzySort(linkedFrom ?? [], query, (c) => c.title)
  if (shown.length === 0) return null
  return (
    <CommandGroup heading="Chats that link here">
      {shown.map((c) => {
        const chat = chats.find((x) => x.id === c.id)
        const row = { id: c.id, title: chat?.title ?? c.title, snippet: null, lastActiveAt: chat?.lastActiveAt ?? 0 }
        return <ChatItem key={c.id} chat={row} query={query} onSelect={() => close(() => void openRow(row))} />
      })}
    </CommandGroup>
  )
}

/** How often the Running page asks for its workers again while it's open: their time and cost move. */
const WORKERS_EVERY_MS = 1000

/**
 * Running… (⌘K): the workers running now in any reply (hand_off's and Claude Code's subagents), each
 * with its model, state, time, cost and Stop; then chats with a reply running, which say what
 * they're doing or waiting on (a background command, a worker); then chats waiting on something
 * outside (a merge, another chat, a timer). ⌘⌫ stops the highlighted worker, as its Stop does.
 */
export function RunningPage({ query, close }: PageProps) {
  const chats = useStore((s) => s.chats)
  const statuses = useStore((s) => s.statuses)
  const merges = useStore((s) => s.merges)
  const carryOns = useStore((s) => s.carryOns)
  const openChat = useStore((s) => s.openChat)
  // Nothing until the workers have come, so the highlight starts on the first of them.
  const [workers, setWorkers] = useState<RunningWorker[] | null>(null)
  // Stop pressed, by row, till the worker goes: a Stop that reached nothing can be pressed again.
  const [stopping, setStopping] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    let gone = false
    const load = (): void => {
      // Not while the window is hidden: nobody's looking.
      if (document.hidden) return
      void api.messages.runningWorkers().then(
        (list) => gone || setWorkers(list),
        () => gone || setWorkers((was) => was ?? []),
      )
    }
    load()
    const timer = setInterval(load, WORKERS_EVERY_MS)
    return () => {
      gone = true
      clearInterval(timer)
    }
  }, [])
  const titles = new Map(chats.map((c) => [c.id, c.title]))
  const keyOf = (w: RunningWorker): string => `worker:${w.chatId}:${w.toolCallId}`
  const stop = (w: RunningWorker): void => {
    const key = keyOf(w)
    if (!w.subagent.stoppable || stopping.has(key)) return
    setStopping((was) => new Set(was).add(key))
    const again = (): void =>
      setStopping((was) => {
        const next = new Set(was)
        next.delete(key)
        return next
      })
    reportErrors(
      api.messages.stopSubagent(w.chatId, w.toolCallId).then(
        (stopped) => stopped || again(),
        (error: unknown) => {
          again()
          throw error
        },
      ),
    )
  }
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Backspace' || !e.metaKey || e.altKey || e.shiftKey || query.trim()) return
      const value = document.querySelector('[cmdk-item][data-selected="true"]')?.getAttribute('data-value') ?? ''
      const worker = workers?.find((w) => value === keyOf(w))
      // Any worker's row takes the key, so one that can't stop yet doesn't leave the page.
      if (!worker) return
      e.preventDefault()
      e.stopPropagation()
      stop(worker)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  })
  if (workers === null) return null
  const shownWorkers = fuzzySort(workers, query, (w) => `${w.task} ${titles.get(w.chatId) ?? ''}`)
  const running = fuzzySort(
    chats.filter((c) => isBusy(statuses[c.id])),
    query,
    (c) => c.title,
  )
  const waiting = fuzzySort(
    chats.filter((c) => !isWorker(c) && !isBusy(statuses[c.id]) && chatWait(c.id, merges, carryOns)),
    query,
    (c) => c.title,
  )
  const row = (c: (typeof chats)[number]) => (
    <ChatItem
      key={c.id}
      chat={{ ...c, snippet: null, bookmarked: c.pinned !== null }}
      query={query}
      onSelect={() => close(() => void openChat(c.id))}
    />
  )
  return (
    <>
      {shownWorkers.length > 0 && (
        <CommandGroup heading="Workers">
          {shownWorkers.map((w) => (
            <WorkerItem
              key={keyOf(w)}
              value={keyOf(w)}
              worker={w}
              chatTitle={titles.get(w.chatId)}
              query={query}
              stopping={stopping.has(keyOf(w))}
              onSelect={() => close(() => void openChat(w.chatId))}
              onStop={() => stop(w)}
            />
          ))}
        </CommandGroup>
      )}
      {running.length > 0 && <CommandGroup heading="Running chats">{running.map(row)}</CommandGroup>}
      {waiting.length > 0 && <CommandGroup heading="Waiting">{waiting.map(row)}</CommandGroup>}
    </>
  )
}

const WORKER_STATE = { queued: 'Waiting its turn', running: 'Running' } as const

/** A running worker's row: what it's doing and in which chat, its model, time, cost, and Stop. */
function WorkerItem({
  value,
  worker,
  chatTitle,
  query,
  stopping,
  onSelect,
  onStop,
}: {
  value: string
  worker: RunningWorker
  chatTitle: string | undefined
  query: string
  stopping: boolean
  onSelect: () => void
  onStop: () => void
}) {
  const sub = worker.subagent
  const model = sub.model && subagentModelName(sub.model)
  // A worker on your keys has a price; Claude Code's subagents (and a plan) only count tokens.
  const cost = sub.usage ? totalUsage([sub.usage]).cost : null
  const spent = cost !== null ? formatCost(cost) : sub.tokens ? `${formatTokens(sub.tokens)} tokens` : null
  const state = sub.state === 'queued' ? WORKER_STATE.queued : WORKER_STATE.running
  const meta = [model, spent, state].filter(Boolean).join(' · ')
  return (
    <CommandItem value={value} onSelect={onSelect}>
      <BotIcon />
      <div className="min-w-0 flex-1">
        <div className="truncate">
          <Matched text={worker.task} query={query} />
        </div>
        <div className="truncate text-xs text-muted-foreground">
          {sub.progress ?? (chatTitle ? `In “${chatTitle}”` : 'In a chat')}
        </div>
      </div>
      {sub.state !== 'queued' && sub.startedAt !== undefined && (
        <RunningTime since={sub.startedAt} className="text-xs" />
      )}
      <span className="max-w-48 truncate text-xs text-muted-foreground tabular-nums">{meta}</span>
      {sub.stoppable && (
        <Button
          size="xs"
          variant="ghost"
          // Not `disabled`: a disabled button drops the mouse-down that keeps the search focused.
          aria-disabled={stopping || undefined}
          className={stopping ? 'opacity-50' : undefined}
          title="Stop this worker; the reply carries on without it"
          // The search keeps the focus, so ↑↓ and typing still work after a click; ⌘⌫ is the key.
          tabIndex={-1}
          onMouseDown={(e) => {
            e.preventDefault()
            e.stopPropagation()
          }}
          onClick={(e) => {
            e.stopPropagation()
            if (!stopping) onStop()
          }}
        >
          {stopping ? 'Stopping…' : 'Stop'}
        </Button>
      )}
    </CommandItem>
  )
}

/**
 * A chat's row. `children` go at its end, after the time (Bookmarks' ⌘1 and ×); the rest of the
 * props go to the row itself, like a drag's.
 */
export function ChatItem({
  chat,
  query,
  onSelect,
  children,
  ...rest
}: { chat: ChatRow; query: string; onSelect: () => void; children?: ReactNode } & Omit<
  ComponentProps<typeof CommandItem>,
  'value' | 'onSelect' | 'children'
>) {
  const status = useChatStatus(chat.id)
  const wait = useChatWait(chat.id)
  return (
    // A search hit names its message too (`@<message>`), for the preview (8.15g).
    <CommandItem value={`chat:${chat.id}${chat.messageId ? `@${chat.messageId}` : ''}`} onSelect={onSelect} {...rest}>
      <MessageSquareIcon />
      <div className="min-w-0 flex-1">
        <div className="truncate">
          <Matched text={chat.title} query={query} />
        </div>
        {chat.snippet && (
          <div className="truncate text-xs text-muted-foreground">
            <Highlight snippet={chat.snippet} />
          </div>
        )}
      </div>
      {/* As the sidebar shows them (Liam's list): its folder by an icon, its first tag as a pill. */}
      {chat.place && (
        <span className="flex max-w-24 items-center gap-1 text-xs text-muted-foreground">
          <FolderIcon aria-hidden className="size-3 shrink-0" style={{ color: `var(--tag-${chat.place.color})` }} />
          <span className="truncate">{chat.place.name}</span>
        </span>
      )}
      {chat.tags && chat.tags.length > 0 && (
        <span
          title={chat.tags.map((t) => `#${t}`).join(' ')}
          className="flex items-center gap-1 text-2xs text-muted-foreground"
        >
          <TagPill tag={chat.tags[0]!} className="max-w-24" />
          {chat.tags.length > 1 && <span>+{chat.tags.length - 1}</span>}
        </span>
      )}
      {chat.archived ? (
        <CircleCheckIcon aria-label="Done" className="size-3 text-muted-foreground" />
      ) : (
        chat.bookmarked && <BookmarkIcon aria-label="Bookmarked" className="size-3 text-muted-foreground" />
      )}
      {status ? <StatusDot status={status} /> : wait && <WaitDot wait={wait} />}
      {isBusy(status) && status.since !== undefined && <RunningTime since={status.since} className="text-xs" />}
      {/* What a running reply is doing can be long ("Read src/renderer/…"): it gives way to the title.
          A chat waiting on a merge says so, and for how long, as its row in the chat list does. */}
      <span className="flex max-w-48 min-w-0 items-center gap-1 truncate text-xs text-muted-foreground tabular-nums">
        {isBusy(status) ? (
          <StatusLabel status={status} />
        ) : wait ? (
          <WaitLabel wait={wait} />
        ) : (
          <>
            <span aria-hidden>{shortAgo(chat.lastActiveAt)}</span>
            <span className="sr-only">{timeAgo(chat.lastActiveAt)}</span>
          </>
        )}
      </span>
      {children}
    </CommandItem>
  )
}
