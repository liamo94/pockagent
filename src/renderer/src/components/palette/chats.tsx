import { ArchiveIcon, MessageSquareIcon } from 'lucide-react'
import { isBusy, STATUS_LABELS } from '@shared/chat-status'
import { fuzzySort } from '@shared/fuzzy'
import { isListed } from '@shared/recent-chats'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { useSearch } from '@/hooks/useSearch'
import { api } from '@/lib/api'
import { timeAgo } from '@/lib/format'
import { useChatStatus, useStore } from '@/lib/store'
import { Highlight } from '../Highlight'
import { StatusDot } from '../StatusDot'
import type { PageProps } from './pages'

/** How many chats the top level shows; "Open chat…" lists every chat. */
const TOP_LEVEL_CHATS = 5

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
  const { openChat, showMessage } = useStore.getState()
  if (row.messageId) await api.messages.reveal(row.id, row.messageId).catch(() => {})
  await openChat(row.id)
  if (row.messageId) showMessage(row.messageId)
}

/**
 * Chats matching the search (titles and messages), else the newest: a few at the top level, all
 * of them on the "Open chat…" page (`all`).
 */
export function ChatList({ query, close, all = false }: PageProps & { all?: boolean }) {
  const chats = useStore((s) => s.chats)
  const results = useSearch(query)
  const rows: ChatRow[] = results
    ? results.map((r) => ({
        id: r.chatId,
        title: r.title,
        snippet: r.snippet,
        messageId: r.messageId,
        lastActiveAt: r.lastActiveAt,
        archived: r.archived,
      }))
    : chats.filter(isListed).map((c) => ({ id: c.id, title: c.title, snippet: null, lastActiveAt: c.lastActiveAt }))
  const shown = all ? rows : rows.slice(0, TOP_LEVEL_CHATS)
  if (shown.length === 0) return null
  return (
    <CommandGroup heading={results ? 'Matching chats' : all ? 'Chats' : 'Recent chats'}>
      {shown.map((c) => (
        <ChatItem key={c.id} chat={c} onSelect={() => close(() => void openRow(c))} />
      ))}
    </CommandGroup>
  )
}

export const ChatPage = (props: PageProps) => <ChatList {...props} all />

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
      {chat.archived && <ArchiveIcon aria-label="Archived" className="size-3 text-muted-foreground" />}
      <StatusDot status={status ?? undefined} />
      <span className="text-xs text-muted-foreground">
        {isBusy(status) ? STATUS_LABELS[status.type] : timeAgo(chat.lastActiveAt)}
      </span>
    </CommandItem>
  )
}
