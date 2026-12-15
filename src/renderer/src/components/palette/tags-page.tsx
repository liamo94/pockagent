import { CheckIcon, MinusIcon, TagIcon } from 'lucide-react'
import { fuzzySort } from '@shared/fuzzy'
import { allTags, hasTag, sameTag, tagName } from '@shared/tags'
import type { Chat } from '@shared/types'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api, reportErrors } from '@/lib/api'
import { useCurrentChat, useStore } from '@/lib/store'
import type { PageProps } from './pages'

/**
 * Tag chat… (11.2): your tags, the chat's own first and ticked. Picking one adds it or takes it
 * off, and ⌘K stays open for the next. A name that isn't a tag yet is offered as a new one. With
 * chats picked in the sidebar (11.8), it tags them all: a tag some of them have shows a dash, and
 * picking it gives it to the rest.
 */
export function TagsPage({ query }: PageProps) {
  const current = useCurrentChat()
  const chats = useStore((s) => s.chats)
  const picked = useStore((s) => s.chatSelection.ids)
  const targets: Chat[] =
    picked.length > 0 ? chats.filter((c) => picked.includes(c.id)) : current && !current.temporary ? [current] : []
  if (targets.length === 0) return null
  const ids = targets.map((c) => c.id)
  const tags = allTags(chats)
  const having = (name: string): number => targets.filter((c) => hasTag(c, name)).length
  const own = (name: string): boolean => having(name) > 0
  const shown = query.trim()
    ? fuzzySort(tags, query.replace(/^#/, ''), (t) => t.name)
    : [...tags.filter((t) => own(t.name)), ...tags.filter((t) => !own(t.name))]
  const typed = tagName(query)
  const isNew = typed !== null && !tags.some((t) => sameTag(t.name, typed))
  const toggle = (name: string): void =>
    reportErrors(having(name) === targets.length ? api.chats.untag(ids, name) : api.chats.tag(ids, name))
  return (
    <CommandGroup
      heading={targets.length === 1 ? `Tags for “${targets[0]!.title}”` : `Tags for ${targets.length} chats`}
    >
      {shown.map((t) => (
        <CommandItem key={t.name} value={`tag:${t.name}`} onSelect={() => toggle(t.name)}>
          <TagIcon />
          <span className="min-w-0 flex-1 truncate">#{t.name}</span>
          <span className="text-xs text-muted-foreground">
            {t.chats} chat{t.chats === 1 ? '' : 's'}
          </span>
          {having(t.name) === targets.length ? (
            <CheckIcon aria-label="Tagged" className="text-brand" />
          ) : (
            own(t.name) && <MinusIcon aria-label={`On ${having(t.name)} of them`} className="text-brand" />
          )}
        </CommandItem>
      ))}
      {isNew && (
        <CommandItem value="tag-new" onSelect={() => reportErrors(api.chats.tag(ids, typed))}>
          <TagIcon />
          <span className="truncate">New tag “{typed}”</span>
        </CommandItem>
      )}
    </CommandGroup>
  )
}
