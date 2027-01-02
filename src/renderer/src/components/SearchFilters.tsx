import { useRef, type RefObject } from 'react'
import { FunnelIcon, XIcon } from 'lucide-react'
import { HAS_KINDS, parseSearch, withFilter, withoutFilter } from '@shared/search-filters'
import { modelName } from '@shared/model-ref'
import { allTags } from '@shared/tags'
import type { ModelRef } from '@shared/types'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useStore } from '@/lib/store'
import { unlisted } from '@shared/hand-offs'

/** What the filter menu calls each `has:`. */
const HAS_NAMES: Record<keyof typeof HAS_KINDS, string> = {
  attachment: 'Any attachment',
  image: 'Images',
  pdf: 'PDFs',
  file: 'Other files',
  link: 'Web pages',
  folder: 'Folders',
  change: 'Changed files',
}

/** The filter menu's dates, as the words they type. */
const WHEN: [string, string][] = [
  ['Today', 'after:today'],
  ['Last 7 days', 'after:last week'],
  ['Last 30 days', 'after:last month'],
]

/**
 * The filters in a search (11.3), each a chip whose × takes it out again, as of `at`. Nothing
 * without any.
 */
export function FilterChips({ query, at, onChange }: { query: string; at: number; onChange: (query: string) => void }) {
  const { words } = parseSearch(query, at)
  if (words.length === 0) return null
  return (
    <div role="group" className="flex flex-wrap gap-1" aria-label="Search filters">
      {/* By place: the same filter can be typed twice. */}
      {words.map((word, i) => (
        <span
          key={i}
          className="flex items-center gap-0.5 rounded-full border border-brand/50 py-0.5 pr-0.5 pl-2 text-2xs"
        >
          {word.label}
          <button
            type="button"
            aria-label={`Remove ${word.label}`}
            title={`Remove ${word.label}`}
            onClick={() => onChange(withoutFilter(query, word))}
            className="rounded-full p-0.5 text-muted-foreground hover:bg-muted active:bg-pressed hover:text-foreground"
          >
            <XIcon className="size-3" />
          </button>
        </span>
      ))}
    </div>
  )
}

/**
 * The funnel beside the sidebar's search (11.3): attachments, dates, the models your chats use and
 * your tags. Picking one types its filter into the search, so it reads the same as typing it.
 */
export function FilterMenu({
  query,
  onChange,
  input,
}: {
  query: string
  onChange: (query: string) => void
  /** The search box, which gets the keyboard back once a filter's picked, to type on. */
  input: RefObject<HTMLInputElement | null>
}) {
  const chats = useStore((s) => s.chats)
  const known = useStore((s) => s.models)
  // The models your chats are on, most recently used first, by name; the filter types the ID.
  const models = [
    ...new Map(chats.filter((c) => !unlisted(c)).map((c): [string, ModelRef] => [c.model.modelId, c.model])).values(),
  ].slice(0, 8)
  const tags = allTags(chats).slice(0, 12)
  const picked = useRef(false)
  const add = (word: string): void => {
    picked.current = true
    onChange(withFilter(query, word))
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Filter the search"
          title="Filter the search"
          className="rounded-sm p-0.5 text-muted-foreground hover:bg-muted active:bg-pressed hover:text-foreground"
        >
          <FunnelIcon className="size-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="max-h-[60vh] w-52 overflow-y-auto"
        onCloseAutoFocus={(e) => {
          if (!picked.current) return
          picked.current = false
          e.preventDefault()
          input.current?.focus()
        }}
      >
        <DropdownMenuLabel>Has</DropdownMenuLabel>
        {(Object.keys(HAS_NAMES) as (keyof typeof HAS_NAMES)[]).map((kind) => (
          <DropdownMenuItem key={kind} onSelect={() => add(`has:${kind}`)}>
            {HAS_NAMES[kind]}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Last message</DropdownMenuLabel>
        {WHEN.map(([name, word]) => (
          <DropdownMenuItem key={word} onSelect={() => add(word)}>
            {name}
          </DropdownMenuItem>
        ))}
        {models.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Model</DropdownMenuLabel>
            {models.map((model) => (
              <DropdownMenuItem key={model.modelId} onSelect={() => add(`model:${model.modelId}`)}>
                {modelName(known, model)}
              </DropdownMenuItem>
            ))}
          </>
        )}
        {tags.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Tag</DropdownMenuLabel>
            {tags.map((tag) => (
              <DropdownMenuItem key={tag.name} onSelect={() => add(`#${tag.name}`)}>
                #{tag.name}
              </DropdownMenuItem>
            ))}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
