import { BookTextIcon, BracesIcon, CheckIcon, GlobeIcon, PencilIcon, PinIcon, XIcon } from 'lucide-react'
import { APPEARANCE_NAMES, THEME_NAMES } from '@shared/commands'
import { oneLine } from '@shared/format'
import { pickKey } from '@shared/frecency'
import { fuzzyScore, fuzzySort } from '@shared/fuzzy'
import { siteOf, typedUrl } from '@shared/pages'
import { sameShape, shapeChoices, shapeFieldNames } from '@shared/structured'
import type { Appearance, ReplyFormat, SavedPrompt, Theme } from '@shared/types'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api, reportErrors } from '@/lib/api'
import { addLink } from '@/lib/attach'
import { useCurrentChat, useStore } from '@/lib/store'
import { ActionsHint } from './actions'
import { APPEARANCE_ICONS, THEME_ICONS } from './icons'
import type { PageProps } from './pages'
import { usePickRank } from './picks'

export function PinsPage({ query }: PageProps) {
  const pins = useStore((s) => (s.currentChatId ? s.pins[s.currentChatId] : undefined))
  const setPinEditor = useStore((s) => s.setPinEditor)
  return (
    <CommandGroup heading="Pinned">
      {fuzzySort(pins ?? [], query, (p) => `${p.name} ${p.text}`).map((p) => (
        <CommandItem key={p.id} value={`pin:${p.id}`} onSelect={() => setPinEditor({ chatId: p.chatId, pinId: p.id })}>
          <PinIcon />
          <div className="min-w-0 flex-1">
            <div className="truncate">{p.name}</div>
            <div className="truncate text-xs text-muted-foreground">{oneLine(p.text)}</div>
          </div>
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

/**
 * The shape the message you're writing asks for (6.34): your saved prompts', then the built-in Event
 * and Contact (9.22), for this message only.
 */
export function ShapePage({ query, close }: PageProps) {
  const prompts = useStore((s) => s.prompts)
  const draftFormat = useStore((s) => s.drafts[s.currentChatId ?? '']?.format ?? null)
  const setDraftFormat = (format: ReplyFormat | null): void =>
    useStore.getState().updateDraft(useStore.getState().currentChatId, (draft) => ({ ...draft, format }))
  const shapes = shapeChoices(prompts)
  return (
    <CommandGroup heading="Reply shape, for this message">
      {draftFormat && fuzzyScore(query, 'None') !== null && (
        <CommandItem value="shape:none" onSelect={() => close(() => setDraftFormat(null))}>
          <XIcon />
          None: an ordinary reply
        </CommandItem>
      )}
      {fuzzySort(shapes, query, (f) => f.name).map((format) => (
        // By its place in the list: two saved prompts can share a name.
        <CommandItem
          key={shapes.indexOf(format)}
          value={`shape:${shapes.indexOf(format)}:${format.name}`}
          onSelect={() => close(() => setDraftFormat(format))}
        >
          <BracesIcon />
          <div className="min-w-0 flex-1">
            <div className="truncate">{format.name}</div>
            <div className="truncate text-xs text-muted-foreground">{shapeFieldNames(format.schema)}</div>
          </div>
          {sameShape(format, draftFormat) && <CheckIcon className="text-brand" />}
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

/** Saved prompts matching the search, to run: `limit` of them at the top level. */
export function PromptList({ query, close, limit }: PageProps & { limit?: number }) {
  const prompts = useStore((s) => s.prompts)
  const runPrompt = useStore((s) => s.runPrompt)
  const rank = usePickRank()
  const addPick = useStore((s) => s.addPick)
  const shown: SavedPrompt[] = fuzzySort(
    prompts,
    query,
    (p) => p.name,
    (p) => rank(pickKey.prompt(p.id)),
  ).slice(0, limit)
  if (shown.length === 0) return null
  return (
    <CommandGroup heading="Saved prompts">
      {shown.map((p) => (
        <CommandItem
          key={p.id}
          value={`prompt:${p.id}`}
          onSelect={() =>
            close(() => {
              addPick(pickKey.prompt(p.id))
              reportErrors(runPrompt(p))
            })
          }
        >
          <BookTextIcon />
          <div className="min-w-0 flex-1">
            <div className="truncate">{p.name}</div>
            <div className="truncate text-xs text-muted-foreground">{oneLine(p.text)}</div>
          </div>
          <ActionsHint />
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

/** Rename starts from the current name (`initialQuery`), so a small fix is a small edit. */
export function RenamePage({ query, close }: PageProps) {
  const chat = useCurrentChat()
  const name = query.trim()
  if (!chat || !name || name === chat.title) return null
  return (
    <CommandGroup heading="Rename chat">
      <CommandItem value="rename" onSelect={() => close(() => void api.chats.rename(chat.id, name))}>
        <PencilIcon />
        <span className="truncate">Rename to “{name}”</span>
      </CommandItem>
    </CommandGroup>
  )
}

export function LinkPage({ query, close }: PageProps) {
  const link = typedUrl(query)
  if (!link) return null
  return (
    <CommandGroup heading="Attach page">
      <CommandItem
        value="attach-page"
        onSelect={() => close(() => void addLink(link, useStore.getState().currentChatId))}
      >
        <GlobeIcon />
        <span className="truncate">Attach the page from {siteOf(link)}</span>
      </CommandItem>
    </CommandGroup>
  )
}

export function AppearancePage({ query, close }: PageProps) {
  const current = useStore((s) => s.settings?.appearance ?? 'system')
  const appearances = fuzzySort(Object.entries(APPEARANCE_NAMES) as [Appearance, string][], query, ([, name]) => name)
  if (appearances.length === 0) return null
  return (
    <CommandGroup heading="Appearance">
      {appearances.map(([appearance, name]) => (
        <CommandItem
          key={appearance}
          value={`appearance:${appearance}`}
          onSelect={() => close(() => void api.settings.update({ appearance }))}
        >
          {APPEARANCE_ICONS[appearance]}
          <span className="flex-1">{name}</span>
          {appearance === current && <CheckIcon className="text-brand" />}
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

/** The theme's colours (12.7), next to Appearance's light and dark. */
export function ThemePage({ query, close }: PageProps) {
  const current = useStore((s) => s.settings?.theme ?? 'pockagent')
  const themes = fuzzySort(Object.entries(THEME_NAMES) as [Theme, string][], query, ([, name]) => name)
  if (themes.length === 0) return null
  return (
    <CommandGroup heading="Theme">
      {themes.map(([theme, name]) => (
        <CommandItem
          key={theme}
          value={`theme:${theme}`}
          onSelect={() => close(() => void api.settings.update({ theme }))}
        >
          {THEME_ICONS[theme]}
          <span className="flex-1">{name}</span>
          {theme === current && <CheckIcon className="text-brand" />}
        </CommandItem>
      ))}
    </CommandGroup>
  )
}
