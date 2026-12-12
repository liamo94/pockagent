import { ArchiveIcon, MessageSquareIcon } from 'lucide-react'
import { isBusy, STATUS_LABELS } from '@shared/chat-status'
import { pickKey } from '@shared/frecency'
import { fuzzySort } from '@shared/fuzzy'
import type { SearchResult } from '@shared/types'
import { isListed } from '@shared/recent-chats'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { useSearch } from '@/hooks/useSearch'
import { api } from '@/lib/api'
import { timeAgo } from '@/lib/format'
import { linkChat } from '@/lib/link-chat'
import { useChatStatus, useStore } from '@/lib/store'
import { Highlight } from '../Highlight'
import { StatusDot } from '../StatusDot'
import { ActionsHint } from './actions'
import type { PageProps } from './pages'
import { usePickRank } from './picks'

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
 * of them on the "Open chat…" page (`all`).
 */
export function ChatList({
  query,
  close,
  all = false,
  onPick = openRow,
  leaveOut,
}: PageProps & {
  all?: boolean
  /** What picking a chat does, if not opening it. */
  onPick?: (row: ChatRow) => void | Promise<void>
  /** A chat not to list, like the one a link would go into. */
  leaveOut?: string | null
}) {
  const chats = useStore((s) => s.chats)
  const rank = usePickRank()
  const results = useSearch(query)
  const rows: ChatRow[] = results
    ? byPicks(results, rank).map((r) => ({
        id: r.chatId,
        title: r.title,
        snippet: r.snippet,
        messageId: r.messageId,
        lastActiveAt: r.lastActiveAt,
        archived: r.archived,
      }))
    : chats.filter(isListed).map((c) => ({ id: c.id, title: c.title, snippet: null, lastActiveAt: c.lastActiveAt }))
  const listed = rows.filter((r) => r.id !== leaveOut)
  const shown = listed.slice(0, all ? PAGE_CHATS : TOP_LEVEL_CHATS)
  if (shown.length === 0) return null
  const more = all ? listed.length - shown.length : 0
  return (
    <CommandGroup heading={results ? 'Matching chats' : all ? 'Chats' : 'Recent chats'}>
      {shown.map((c) => (
        <ChatItem key={c.id} chat={c} onSelect={() => close(() => void onPick(c))} />
      ))}
      {more > 0 && (
        <CommandItem value="chat:more" disabled>
          Type to search {more.toLocaleString()} older chats
        </CommandItem>
      )}
    </CommandGroup>
  )
}

export const ChatPage = (props: PageProps) => <ChatList {...props} all />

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
        return <ChatItem key={c.id} chat={row} onSelect={() => close(() => void openRow(row))} />
      })}
    </CommandGroup>
  )
}

/** Chats with a reply or a summary running. */
export function RunningPage({ query, close }: PageProps) {
  const chats = useStore((s) => s.chats)
  const statuses = useStore((s) => s.statuses)
  const openChat = useStore((s) => s.openChat)
  const running = fuzzySort(
    chats.filter((c) => isBusy(statuses[c.id])),
    query,
    (c) => c.title,
  )
  if (running.length === 0) return null
  return (
    <CommandGroup heading="Running chats">
      {running.map((c) => (
        <ChatItem key={c.id} chat={{ ...c, snippet: null }} onSelect={() => close(() => void openChat(c.id))} />
      ))}
    </CommandGroup>
  )
}

function ChatItem({ chat, onSelect }: { chat: ChatRow; onSelect: () => void }) {
  const status = useChatStatus(chat.id)
  return (
    <CommandItem value={`chat:${chat.id}`} onSelect={onSelect}>
      <MessageSquareIcon />
      <div className="min-w-0 flex-1">
        <div className="truncate">{chat.title}</div>
        {chat.snippet && (
          <div className="truncate text-xs text-muted-foreground">
            <Highlight snippet={chat.snippet} />
          </div>
        )}
      </div>
      <ActionsHint />
      {chat.archived && <ArchiveIcon aria-label="Archived" className="size-3 text-muted-foreground" />}
      <StatusDot status={status ?? undefined} />
      <span className="text-xs text-muted-foreground">
        {isBusy(status) ? STATUS_LABELS[status.type] : timeAgo(chat.lastActiveAt)}
      </span>
    </CommandItem>
  )
}
