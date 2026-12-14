import { useEffect, useState } from 'react'
import { FolderOpenIcon, NotebookTextIcon } from 'lucide-react'
import { toast } from 'sonner'
import type { VaultNote } from '@shared/types'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api, reportErrors } from '@/lib/api'
import { timeAgo } from '@/lib/format'
import { useStore } from '@/lib/store'
import type { PageProps } from './pages'

/**
 * Saved… (11.11): the notes Export… saved to your vault, newest first, searched by their title and
 * text. Picking one opens it in the editor Settings picks; its front matter links back to the chat.
 */
export function SavedPage({ query, close }: PageProps) {
  const vault = useStore((s) => !!s.settings?.vaultFolder)
  const [notes, setNotes] = useState<VaultNote[] | null>(null)
  useEffect(() => {
    let cancelled = false
    const timer = setTimeout(() => {
      void api.vault.search(query).then((found) => !cancelled && setNotes(found))
    }, 120)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query])
  // No vault yet: pick one here, as the first Save to your vault would ask.
  if (!vault) {
    return (
      <CommandGroup heading="Saved in your vault">
        <CommandItem value="saved:pick" onSelect={() => close(() => reportErrors(api.vault.pick()))}>
          <FolderOpenIcon />
          <span className="truncate">Choose a vault folder…</span>
        </CommandItem>
      </CommandGroup>
    )
  }
  if (!notes || notes.length === 0) return null
  const open = (note: VaultNote): void =>
    void api.vault.open(note.fileName).then(
      (error) => error && toast.error(error),
      (error: Error) => toast.error(error.message),
    )
  return (
    <CommandGroup heading="Saved in your vault">
      {notes.map((note) => (
        <CommandItem key={note.fileName} value={`saved:${note.fileName}`} onSelect={() => close(() => open(note))}>
          <NotebookTextIcon />
          <div className="min-w-0 flex-1">
            <div className="truncate">{note.title}</div>
            {note.snippet && <div className="truncate text-xs text-muted-foreground">{note.snippet}</div>}
          </div>
          <span className="shrink-0 text-xs text-muted-foreground">
            {note.saved && timeAgo(new Date(note.saved).getTime())}
          </span>
        </CommandItem>
      ))}
    </CommandGroup>
  )
}
