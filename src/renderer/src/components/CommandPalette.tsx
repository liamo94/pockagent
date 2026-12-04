import { useState, type ReactNode } from 'react'
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  Building2Icon,
  CheckIcon,
  ClipboardListIcon,
  ClipboardPasteIcon,
  CpuIcon,
  EyeOffIcon,
  Maximize2Icon,
  MessageSquareIcon,
  PinIcon,
  SettingsIcon,
  ShrinkIcon,
  SquareIcon,
  SquarePenIcon,
} from 'lucide-react'
import { COMMANDS, commandApplies, commandLabel, type CommandId } from '@shared/commands'
import { fuzzySort } from '@shared/fuzzy'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@/components/ui/command'
import { useSearch } from '@/hooks/useSearch'
import { runCommand, useCommandContext } from '@/lib/commands'
import { billingNote, formatShortcut, sameModel, timeAgo } from '@/lib/format'
import { isBusy, STATUS_LABELS } from '@shared/chat-status'
import { useCurrentModel, useCurrentProvider, useStore, type PalettePage } from '@/lib/store'
import { Highlight } from './Highlight'
import { ModelRow } from './ModelPicker'
import { StatusDot } from './StatusDot'

const ICONS: Partial<Record<CommandId, ReactNode>> = {
  'choose-provider': <Building2Icon />,
  'choose-model': <CpuIcon />,
  'new-chat': <SquarePenIcon />,
  'toggle-expanded': <Maximize2Icon />,
  'toggle-pinned': <PinIcon />,
  'hide-window': <EyeOffIcon />,
  'open-settings': <SettingsIcon />,
  'paste-last-reply': <ClipboardPasteIcon />,
  'archive-chat': <ArchiveIcon />,
  'unarchive-chat': <ArchiveRestoreIcon />,
  'copy-summary': <ClipboardListIcon />,
  'compact-chat': <ShrinkIcon />,
  'stop-reply': <SquareIcon />,
}

const PAGE_PLACEHOLDER: Record<PalettePage, string> = {
  provider: 'Choose a provider…',
  model: 'Choose a model…',
}

/** ⌘K: jump to any chat (searching titles and messages) or run a command. */
export function CommandPalette() {
  const palette = useStore((s) => s.palette)
  const closePalette = useStore((s) => s.closePalette)
  return (
    <CommandDialog
      open={!!palette}
      onOpenChange={(open) => {
        if (!open) closePalette()
      }}
      shouldFilter={false}
      showCloseButton={false}
      className="top-16 translate-y-0 sm:max-w-md"
    >
      {/* The dialog only renders this while open. Keyed, so each list starts with an empty search. */}
      <PaletteBody key={palette?.page ?? 'commands'} page={palette?.page ?? null} />
    </CommandDialog>
  )
}

/** What ⌘K shows: the commands and chats, or one of its lists. */
function PaletteBody({ page }: { page: PalettePage | null }) {
  const openPalette = useStore((s) => s.openPalette)
  const closePalette = useStore((s) => s.closePalette)
  const chats = useStore((s) => s.chats)
  const statuses = useStore((s) => s.statuses)
  const openChat = useStore((s) => s.openChat)
  const providers = useStore((s) => s.providers)
  const setProvider = useStore((s) => s.setProvider)
  const setModel = useStore((s) => s.setModel)
  const currentModel = useCurrentModel()
  const currentProvider = useCurrentProvider()
  const ctx = useCommandContext()
  const shortcuts = useStore((s) => s.settings?.windowShortcuts)
  const recent = useStore((s) => s.recentCommands)
  const addRecentCommand = useStore((s) => s.addRecentCommand)
  const [query, setQuery] = useState('')
  const results = useSearch(page ? '' : query)

  // Recently picked first; the best matches first once you type, recent first among equals.
  const recentRank = (id: string): number => (recent.includes(id) ? recent.indexOf(id) : recent.length)
  const commands = COMMANDS.filter((c) => !('inPalette' in c) && commandApplies(c, ctx))
    .map((c) => ({ id: c.id, title: commandLabel(c, ctx), shortcut: shortcuts?.[c.id] }))
    .sort((a, b) => recentRank(a.id) - recentRank(b.id))
  const shownCommands = fuzzySort(commands, query, (c) => c.title)
  const shownChats = results
    ? results.map((r) => ({ id: r.chatId, title: r.title, snippet: r.snippet, lastActiveAt: r.lastActiveAt }))
    : chats
        .filter((c) => !c.archivedAt)
        .slice(0, 12)
        .map((c) => ({ id: c.id, title: c.title, snippet: null, lastActiveAt: c.lastActiveAt }))

  const close = (then: () => void): void => {
    closePalette()
    then()
  }
  const pageProviders = fuzzySort(
    providers.filter((p) => p.connected),
    query,
    (p) => p.name,
  )
  const pageModels = fuzzySort(currentProvider?.models ?? [], query, (m) => `${m.name} ${m.modelId}`)

  return (
    <>
      <CommandInput
        autoFocus
        value={query}
        onValueChange={setQuery}
        placeholder={page ? PAGE_PLACEHOLDER[page] : 'Search chats or type a command…'}
        onKeyDown={(e) => {
          // Backspace on an empty search goes back from a list to the commands.
          if (page && e.key === 'Backspace' && !query) openPalette(null)
        }}
      />
      <CommandList>
        <CommandEmpty>Nothing found.</CommandEmpty>
        {page === 'provider' && (
          <CommandGroup heading="Provider">
            {pageProviders.map((p) => (
              <CommandItem key={p.id} value={`provider:${p.id}`} onSelect={() => close(() => void setProvider(p.id))}>
                <div className="min-w-0 flex-1">
                  <div>{p.name}</div>
                  <div className="text-xs text-muted-foreground">{billingNote(p)}</div>
                </div>
                {p.id === currentProvider?.id && <CheckIcon className="text-teal" />}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {page === 'model' && (
          <CommandGroup heading={currentProvider ? `${currentProvider.name} models` : 'Models'}>
            {pageModels.map((m) => (
              <CommandItem key={m.modelId} value={`model:${m.modelId}`} onSelect={() => close(() => void setModel(m))}>
                <ModelRow model={m} selected={sameModel(m, currentModel)} />
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {!page && shownCommands.length > 0 && (
          <CommandGroup heading="Commands">
            {shownCommands.map((c) => (
              // Commands that open one of ⌘K's lists reopen it straight away.
              <CommandItem
                key={c.id}
                value={`command:${c.id}`}
                onSelect={() =>
                  close(() => {
                    addRecentCommand(c.id)
                    runCommand(c.id)
                  })
                }
              >
                {ICONS[c.id]}
                {c.title}
                {c.shortcut && <CommandShortcut>{formatShortcut(c.shortcut)}</CommandShortcut>}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {!page && shownChats.length > 0 && (
          <CommandGroup heading={results ? 'Matching chats' : 'Recent chats'}>
            {shownChats.map((c) => (
              <CommandItem key={c.id} value={`chat:${c.id}`} onSelect={() => close(() => void openChat(c.id))}>
                <MessageSquareIcon />
                <div className="min-w-0 flex-1">
                  <div className="truncate">{c.title}</div>
                  {c.snippet && (
                    <div className="truncate text-xs text-muted-foreground">
                      <Highlight snippet={c.snippet} />
                    </div>
                  )}
                </div>
                <StatusDot status={statuses[c.id]} />
                <span className="text-xs text-muted-foreground">
                  {isBusy(statuses[c.id]) ? STATUS_LABELS[statuses[c.id]!.type] : timeAgo(c.lastActiveAt)}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </>
  )
}
