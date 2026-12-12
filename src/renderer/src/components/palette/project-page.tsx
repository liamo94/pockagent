import { FolderOpenIcon } from 'lucide-react'
import { shortPath } from '@shared/folders'
import { fuzzySort } from '@shared/fuzzy'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { useStore } from '@/lib/store'
import type { PageProps } from './pages'

/** ⌘K's "New chat in project…" (8.6): a new chat linked to the project's folder, with its defaults. */
export function ProjectsPage({ query, close }: PageProps) {
  const projects = useStore((s) => s.projects)
  const home = useStore((s) => s.home)
  const newChatInProject = useStore((s) => s.newChatInProject)
  return (
    <CommandGroup heading="New chat in">
      {fuzzySort(projects, query, (p) => `${p.name} ${p.folder}`).map((p) => (
        <CommandItem key={p.id} value={`project:${p.id}`} onSelect={() => close(() => void newChatInProject(p.id))}>
          <FolderOpenIcon />
          <span className="truncate">{p.name}</span>
          <span className="ml-auto truncate text-xs text-muted-foreground">{shortPath(p.folder, home)}</span>
        </CommandItem>
      ))}
    </CommandGroup>
  )
}
