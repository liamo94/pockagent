import { FolderIcon, FolderOpenIcon } from 'lucide-react'
import { filterChoices, filterKey } from '@shared/chat-filter'
import { fuzzySort } from '@shared/fuzzy'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { useStore } from '@/lib/store'
import type { PageProps } from './pages'

/**
 * ⌘K's "New chat in project…" (8.6): a new chat linked to the project's folder, with its defaults.
 * Every folder a chat has been linked to is a project (Liam, 26 December 2026), so the ones with
 * settings come first, most recently used, then the rest, as Chats in project… lists them.
 */
export function ProjectsPage({ query, close }: PageProps) {
  const chats = useStore((s) => s.chats)
  const projects = useStore((s) => s.projects)
  const home = useStore((s) => s.home)
  const { newChatInProject, newChatInFolder } = useStore.getState()
  const choices = filterChoices(chats, projects, home).filter(
    (c) => c.filter.kind === 'project' || c.filter.kind === 'folder',
  )
  if (choices.length === 0) return null
  return (
    <CommandGroup heading="New chat in">
      {fuzzySort(choices, query, (c) => `${c.name} ${c.where}`).map(({ filter, name, where }) => (
        <CommandItem
          key={filterKey(filter)}
          value={`project:${filterKey(filter)}`}
          onSelect={() =>
            close(() => {
              if (filter.kind === 'project') void newChatInProject(filter.id)
              else if (filter.kind === 'folder') void newChatInFolder(filter.path)
            })
          }
        >
          {filter.kind === 'project' ? <FolderOpenIcon /> : <FolderIcon />}
          <span className="truncate">{name}</span>
          <span className="ml-auto truncate text-xs text-muted-foreground">{where}</span>
        </CommandItem>
      ))}
    </CommandGroup>
  )
}
