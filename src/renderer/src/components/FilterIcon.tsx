import { CodeXmlIcon, FolderIcon, FolderMinusIcon, FolderOpenIcon, TagIcon } from 'lucide-react'
import type { ChatFilter } from '@shared/chat-filter'

/**
 * What the sidebar's filter shows (8.7): an open folder for a project, a folder, a tag (11.2), no
 * folder, or chats that changed files, with the mark their rows have (12.19).
 */
export function FilterIcon({ filter, className }: { filter: ChatFilter | null; className?: string }) {
  if (filter?.kind === 'project') return <FolderOpenIcon className={className} />
  if (filter?.kind === 'tag') return <TagIcon className={className} />
  if (filter?.kind === 'no-folder') return <FolderMinusIcon className={className} />
  if (filter?.kind === 'changed') return <CodeXmlIcon className={className} />
  return <FolderIcon className={className} />
}
