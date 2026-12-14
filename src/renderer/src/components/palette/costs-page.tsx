import { useEffect, useState } from 'react'
import { MessageSquareIcon } from 'lucide-react'
import { fuzzySort } from '@shared/fuzzy'
import type { UsageEntry } from '@shared/types'
import { totalLabel } from '@shared/usage-display'
import { costByChat, rangeStart, type ChatCost } from '@shared/usage-report'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api } from '@/lib/api'
import { useStore } from '@/lib/store'
import type { PageProps } from './pages'

/**
 * Costliest chats… (11.5): this month's chats by what they cost, from the usage log, each opening
 * its chat. Temporary and deleted chats' spending come as a row each, with nothing to open.
 */
export function CostsPage({ query, close }: PageProps) {
  const chats = useStore((s) => s.chats)
  const openChat = useStore((s) => s.openChat)
  const [entries, setEntries] = useState<UsageEntry[] | null>(null)
  useEffect(() => {
    void api.usage.list(rangeStart('month')).then(setEntries)
  }, [])
  if (!entries) return null
  const name = (c: ChatCost): string =>
    c.kind === 'chat'
      ? (chats.find((x) => x.id === c.chatId)?.title ?? 'Chat')
      : c.kind === 'temporary'
        ? 'Temporary chats'
        : 'Deleted chats'
  const rows = fuzzySort(
    costByChat(entries, (id) => chats.some((c) => c.id === id)),
    query,
    name,
  )
  if (rows.length === 0) return null
  return (
    <CommandGroup heading="This month">
      {rows.map((c) => (
        <CommandItem
          key={c.kind === 'chat' ? c.chatId : c.kind}
          value={`cost:${c.kind === 'chat' ? c.chatId : c.kind}`}
          disabled={c.kind !== 'chat'}
          onSelect={() => c.kind === 'chat' && close(() => void openChat(c.chatId))}
        >
          <MessageSquareIcon />
          <span className="min-w-0 flex-1 truncate">{name(c)}</span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {c.calls} call{c.calls === 1 ? '' : 's'}
          </span>
          <span className="text-xs tabular-nums">{totalLabel(c.total)}</span>
        </CommandItem>
      ))}
    </CommandGroup>
  )
}
