import { CheckIcon, TagIcon } from 'lucide-react'
import { fuzzySort } from '@shared/fuzzy'
import { allTags, hasTag, sameTag, tagName } from '@shared/tags'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api, reportErrors } from '@/lib/api'
import { useCurrentChat, useStore } from '@/lib/store'
import type { PageProps } from './pages'

/**
 * Tag chat… (11.2): your tags, the chat's own first and ticked. Picking one adds it or takes it
 * off, and ⌘K stays open for the next. A name that isn't a tag yet is offered as a new one.
 */
export function TagsPage({ query }: PageProps) {
  const chat = useCurrentChat()
  const chats = useStore((s) => s.chats)
  if (!chat) return null
  const tags = allTags(chats)
  const own = (name: string): boolean => hasTag(chat, name)
  const shown = query.trim()
    ? fuzzySort(tags, query.replace(/^#/, ''), (t) => t.name)
    : [...tags.filter((t) => own(t.name)), ...tags.filter((t) => !own(t.name))]
  const typed = tagName(query)
  const isNew = typed !== null && !tags.some((t) => sameTag(t.name, typed))
  const toggle = (name: string): void =>
    reportErrors(own(name) ? api.chats.untag([chat.id], name) : api.chats.tag([chat.id], name))
  return (
    <CommandGroup heading={`Tags for “${chat.title}”`}>
      {shown.map((t) => (
        <CommandItem key={t.name} value={`tag:${t.name}`} onSelect={() => toggle(t.name)}>
          <TagIcon />
          <span className="min-w-0 flex-1 truncate">#{t.name}</span>
          <span className="text-xs text-muted-foreground">
            {t.chats} chat{t.chats === 1 ? '' : 's'}
          </span>
          {own(t.name) && <CheckIcon aria-label="Tagged" className="text-teal" />}
        </CommandItem>
      ))}
      {isNew && (
        <CommandItem value="tag-new" onSelect={() => reportErrors(api.chats.tag([chat.id], typed))}>
          <TagIcon />
          <span className="truncate">New tag “{typed}”</span>
        </CommandItem>
      )}
    </CommandGroup>
  )
}
