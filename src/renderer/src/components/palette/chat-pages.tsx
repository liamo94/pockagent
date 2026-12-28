import { useEffect } from 'react'
import { BookTextIcon, BracesIcon, CheckIcon, GlobeIcon, PencilIcon, PinIcon, XIcon } from 'lucide-react'
import { DENSITY_NAMES, MESSAGE_FONT_NAMES, type Density, type MessageFont } from '@shared/appearance'
import { APPEARANCE_NAMES, WINDOW_OPENS_NAMES } from '@shared/commands'
import { themeColour } from '@shared/custom-themes'
import { THEMES } from '@shared/themes'
import { oneLine } from '@shared/format'
import { pickKey } from '@shared/frecency'
import { fuzzyScore, fuzzySort } from '@shared/fuzzy'
import { siteOf, typedUrl } from '@shared/pages'
import { sameShape, shapeChoices, shapeFieldNames } from '@shared/structured'
import type { Appearance, ReplyFormat, SavedPrompt, WindowOpens } from '@shared/types'
import { placeWords, WINDOW_PLACE_NAMES, type WindowPlace } from '@shared/window-move'
import { PRESET_NAMES, WINDOW_PRESETS, WINDOW_SHARES, windowSizeName, type WindowSize } from '@shared/window-size'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api, reportErrors } from '@/lib/api'
import { addLink } from '@/lib/attach'
import { addMessageFont } from '@/lib/fonts'
import { useCurrentChat, useStore } from '@/lib/store'
import { APPEARANCE_ICONS, PlaceIcon, themeDot } from './icons'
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
          {sameShape(format, draftFormat) && <CheckIcon className="text-foreground" />}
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
          {appearance === current && <CheckIcon className="text-foreground" />}
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

/** The theme's colours (12.7), next to Appearance's light and dark, then your own themes. */
export function ThemePage({ query, close }: PageProps) {
  const current = useStore((s) => s.settings?.theme ?? 'pockagent')
  const customs = useStore((s) => s.settings?.customThemes)
  const macAccent = useStore((s) => s.macAccent)
  const all = [
    ...THEMES.map((t) => ({ id: t.id as string, name: t.name, colour: t.colour })),
    ...(customs ?? []).map((t) => ({ id: t.id, name: t.name, colour: themeColour(t, macAccent) })),
  ]
  const themes = fuzzySort(all, query, (t) => t.name)
  if (themes.length === 0) return null
  return (
    <CommandGroup heading="Theme">
      {themes.map((t) => (
        <CommandItem
          key={t.id}
          value={`theme:${t.id}`}
          onSelect={() => close(() => void api.settings.update({ theme: t.id }))}
        >
          {themeDot(t.colour)}
          <span className="flex-1">{t.name}</span>
          {t.id === current && <CheckIcon className="text-foreground" />}
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

/**
 * Window size: … (12.17): Small, Medium and Large for the window you're in, then shares of the
 * screen. A share of the small window is its height; it stays a column.
 */
export function WindowSizePage({ query, close }: PageProps) {
  const expanded = useStore((s) => s.expanded)
  const presets = WINDOW_PRESETS[expanded ? 'expanded' : 'compact']
  const sizes: WindowSize[] = [
    ...(Object.keys(PRESET_NAMES) as (keyof typeof PRESET_NAMES)[]).map((preset) => ({ preset })),
    ...WINDOW_SHARES.map((share) => ({ share })),
  ]
  const shown = fuzzySort(sizes, query, windowSizeName)
  // The preset it's at now, if any: the window's points are the page's CSS pixels.
  const now = (size: WindowSize): boolean =>
    'preset' in size && presets[size.preset][0] === window.innerWidth && presets[size.preset][1] === window.innerHeight
  if (shown.length === 0) return null
  return (
    <CommandGroup heading={expanded ? 'Expanded window' : 'Small window'}>
      {shown.map((size) => (
        <CommandItem
          key={windowSizeName(size)}
          value={`window-size:${windowSizeName(size)}`}
          onSelect={() => close(() => api.window.resize(size))}
        >
          <span className="flex-1">{windowSizeName(size)}</span>
          <span className="text-xs text-muted-foreground">
            {'preset' in size ? presets[size.preset].join(' × ') : expanded ? 'Width and height' : 'Height'}
          </span>
          {now(size) && <CheckIcon className="text-foreground" />}
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

/**
 * Move window… (Liam): one of the nine places on the screen it's on, each with a picture of where.
 * ⌥⌃⌘ and the arrows step between them, and ⌃⌘ and the arrows nudge it a little.
 */
export function WindowPlacePage({ query, close }: PageProps) {
  const places = fuzzySort(
    Object.entries(WINDOW_PLACE_NAMES) as [WindowPlace, string][],
    query,
    ([place, name]) => `${name} ${placeWords(place)}`,
  )
  if (places.length === 0) return null
  return (
    <CommandGroup heading="Move window">
      {places.map(([place, name]) => (
        <CommandItem key={place} value={`window-place:${place}`} onSelect={() => close(() => api.window.move(place))}>
          <PlaceIcon place={place} />
          {name}
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

/** Window opens: … (12.17): where a hotkey opens it. Clicking the menu bar icon always opens under it. */
export function WindowOpensPage({ query, close }: PageProps) {
  const current = useStore((s) => s.settings?.windowOpens ?? 'cursor')
  const choices = fuzzySort(Object.entries(WINDOW_OPENS_NAMES) as [WindowOpens, string][], query, ([, name]) => name)
  if (choices.length === 0) return null
  return (
    <CommandGroup heading="Window opens">
      {choices.map(([opens, name]) => (
        <CommandItem
          key={opens}
          value={`window-opens:${opens}`}
          onSelect={() => close(() => void api.settings.update({ windowOpens: opens }))}
        >
          <span className="flex-1">{name}</span>
          {opens === current && <CheckIcon className="text-foreground" />}
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

/** Message font: … (12.18), each name set in its own font. */
export function MessageFontPage({ query, close }: PageProps) {
  const current = useStore((s) => s.settings?.messageFont ?? 'system')
  // Each name is shown in its own font.
  useEffect(() => {
    addMessageFont('rounded')
    addMessageFont('serif')
  }, [])
  const fonts = fuzzySort(Object.entries(MESSAGE_FONT_NAMES) as [MessageFont, string][], query, ([, name]) => name)
  if (fonts.length === 0) return null
  return (
    <CommandGroup heading="Message font">
      {fonts.map(([font, name]) => (
        <CommandItem
          key={font}
          value={`message-font:${font}`}
          onSelect={() => close(() => void api.settings.update({ messageFont: font }))}
        >
          <span className="flex-1" style={{ fontFamily: MESSAGE_FONT_FAMILIES[font] }}>
            {name}
          </span>
          {font === current && <CheckIcon className="text-foreground" />}
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

/** The families styles.css sets for each message font, to show each name in its own. */
export const MESSAGE_FONT_FAMILIES: Record<MessageFont, string> = {
  system: 'var(--font-sans)',
  rounded: "'Message Rounded', -apple-system, sans-serif",
  serif: "'Message Serif', Georgia, serif",
}

/** Density: … (12.18). */
export function DensityPage({ query, close }: PageProps) {
  const current = useStore((s) => s.settings?.density ?? 'comfortable')
  const choices = fuzzySort(Object.entries(DENSITY_NAMES) as [Density, string][], query, ([, name]) => name)
  if (choices.length === 0) return null
  return (
    <CommandGroup heading="Density">
      {choices.map(([density, name]) => (
        <CommandItem
          key={density}
          value={`density:${density}`}
          onSelect={() => close(() => void api.settings.update({ density }))}
        >
          <span className="flex-1">{name}</span>
          {density === current && <CheckIcon className="text-foreground" />}
        </CommandItem>
      ))}
    </CommandGroup>
  )
}
