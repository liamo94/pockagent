import { useEffect, useState } from 'react'
import { ClipboardIcon, ImageIcon } from 'lucide-react'
import type { ClipboardEntry } from '@shared/types'
import { fuzzySort } from '@shared/fuzzy'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api, reportErrors } from '@/lib/api'
import { formatBytes } from '@/lib/attachments'
import { addToDraft, draftAttachment, useStore } from '@/lib/store'
import type { PageProps } from './pages'

/**
 * ⌘K → Clipboard history (10.3): what you copied this week, newest first. Picking one attaches it,
 * as the clipboard chip attaches what's copied now. Only you see it: no tool reads it.
 */
export function ClipboardHistoryPage({ query, close }: PageProps) {
  const [entries, setEntries] = useState<ClipboardEntry[] | null>(null)
  const [now] = useState(Date.now)
  useEffect(() => reportErrors(api.clipboard.history().then(setEntries)), [])
  const attach = (entry: ClipboardEntry): void =>
    close(() =>
      reportErrors(
        api.clipboard.fromHistory(entry.id).then((input) => {
          if (!input) return
          addToDraft(useStore.getState().currentChatId, draftAttachment(input))
          useStore.getState().focusComposer()
        }),
      ),
    )
  return (
    <CommandGroup heading="Copied this week">
      {fuzzySort(entries ?? [], query, (e) => e.preview).map((entry) => (
        <CommandItem key={entry.id} value={`clip:${entry.id}`} onSelect={() => attach(entry)}>
          {entry.kind === 'image' ? <ImageIcon /> : <ClipboardIcon />}
          <div className="min-w-0 flex-1">
            <div className="truncate">{entry.kind === 'image' ? `Image ${entry.preview}` : entry.preview}</div>
            <div className="truncate text-xs text-muted-foreground">
              {ago(entry.at, now)} · {formatBytes(entry.size)}
            </div>
          </div>
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
function ago(at: number, now: number): string {
  const minutes = Math.round((now - at) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  return `${days} ${days === 1 ? 'day' : 'days'} ago`
}
