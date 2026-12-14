import { FolderIcon, FolderOpenIcon, TagIcon } from 'lucide-react'
import type { ChatFilter } from '@shared/chat-filter'

/** What the sidebar's filter shows (8.7): an open folder for a project, a folder, or a tag (11.2). */
export function FilterIcon({ filter, className }: { filter: ChatFilter | null; className?: string }) {
  if (filter?.kind === 'project') return <FolderOpenIcon className={className} />
  if (filter?.kind === 'tag') return <TagIcon className={className} />
  return <FolderIcon className={className} />
}
