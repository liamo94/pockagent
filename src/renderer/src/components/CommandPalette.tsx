import { useState, type ReactNode } from 'react'
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  Building2Icon,
  CheckIcon,
  ClipboardListIcon,
  ClipboardPasteIcon,
  CopyIcon,
  DownloadIcon,
  FolderOpenIcon,
  SearchIcon,
  KeyboardIcon,
  KeyRoundIcon,
  MonitorIcon,
  MoonIcon,
  PlugIcon,
  RefreshCwIcon,
  StethoscopeIcon,
  SunIcon,
  SunMoonIcon,
  CpuIcon,
  FileCodeIcon,
  FileTextIcon,
  MessagesSquareIcon,
  PencilIcon,
  RotateCcwIcon,
  ChevronsRightIcon,
  Trash2Icon,
  ArchiveRestoreIcon as ReopenIcon,
  LoaderIcon,
  MailIcon,
  EyeOffIcon,
  Maximize2Icon,
  MessageSquareIcon,
  PanelLeftIcon,
  PinIcon,
  SettingsIcon,
  ShrinkIcon,
  SquareArrowOutUpRightIcon,
  SquareIcon,
  SquarePenIcon,
} from 'lucide-react'
import { APPEARANCE_NAMES, COMMANDS, commandApplies, commandLabel, type CommandId } from '@shared/commands'
import { fuzzySort } from '@shared/fuzzy'
import type { Appearance } from '@shared/types'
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
import { api } from '@/lib/api'
import { runCommand, useCommandContext } from '@/lib/commands'
import { billingNote, formatShortcut, sameModel, timeAgo } from '@/lib/format'
import { isBusy, STATUS_LABELS } from '@shared/chat-status'
import { useChatStatus, useCurrentModel, useCurrentProvider, useStore, type PalettePage } from '@/lib/store'
import { Highlight } from './Highlight'
import { ModelRow } from './ModelPicker'
import { ShortcutsPage } from './ShortcutsPage'
import { StatusDot } from './StatusDot'

const ICONS: Partial<Record<CommandId, ReactNode>> = {
  'choose-provider': <Building2Icon />,
  'choose-model': <CpuIcon />,
  'new-chat': <SquarePenIcon />,
  'open-chat': <MessagesSquareIcon />,
  'next-unread-chat': <MailIcon />,
  'running-chats': <LoaderIcon />,
  'reopen-deleted-chat': <ReopenIcon />,
  'copy-last-reply': <CopyIcon />,
  'copy-last-code-block': <FileCodeIcon />,
  'copy-chat-markdown': <FileTextIcon />,
  'export-chat': <DownloadIcon />,
  'open-in-editor': <SquareArrowOutUpRightIcon />,
  'regenerate-reply': <RotateCcwIcon />,
  'continue-reply': <ChevronsRightIcon />,
  'edit-last-message': <PencilIcon />,
  'find-in-chat': <SearchIcon />,
  'rename-chat': <PencilIcon />,
  'delete-chat': <Trash2Icon />,
  'toggle-expanded': <Maximize2Icon />,
  'toggle-sidebar': <PanelLeftIcon />,
  'toggle-pinned': <PinIcon />,
  'hide-window': <EyeOffIcon />,
  'open-settings': <SettingsIcon />,
  'show-shortcuts': <KeyboardIcon />,
  'choose-appearance': <SunMoonIcon />,
  'add-api-key': <KeyRoundIcon />,
  'connect-claude-code': <PlugIcon />,
  'refresh-models': <RefreshCwIcon />,
  'open-data-folder': <FolderOpenIcon />,
  'copy-diagnostics': <StethoscopeIcon />,
  'paste-last-reply': <ClipboardPasteIcon />,
  'archive-chat': <ArchiveIcon />,
  'unarchive-chat': <ArchiveRestoreIcon />,
  'copy-summary': <ClipboardListIcon />,
  'compact-chat': <ShrinkIcon />,
  'stop-reply': <SquareIcon />,
}

const APPEARANCE_ICONS: Record<Appearance, ReactNode> = {
  system: <MonitorIcon />,
  light: <SunIcon />,
  dark: <MoonIcon />,
}

const PAGE_PLACEHOLDER: Record<PalettePage, string> = {
  provider: 'Choose a provider…',
  model: 'Choose a model…',
  chat: 'Search chats…',
  running: 'Search running chats…',
  rename: 'New name…',
  appearance: 'Choose an appearance…',
  shortcuts: 'Search shortcuts…',
}

/** How many chats and models the top level shows; "Open chat…" lists every chat. */
const TOP_LEVEL_CHATS = 5
const TOP_LEVEL_MODELS = 5

interface ChatRow {
  id: string
  title: string
  snippet: string | null
  lastActiveAt: number
}

/** ⌘K: run a command, switch model, or jump to any chat (searching titles and messages). */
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

/** What ⌘K shows: commands, models and chats, or one of its lists. */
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
  // Rename starts from the current name, so a small fix is a small edit.
  const [query, setQuery] = useState(page === 'rename' ? (ctx.chat?.title ?? '') : '')
  const results = useSearch(!page || page === 'chat' ? query : '')

  // Recently picked first; the best matches first once you type, recent first among equals.
  const recentRank = (id: string): number => (recent.includes(id) ? recent.indexOf(id) : recent.length)
  const commands = COMMANDS.filter((c) => !('inPalette' in c) && commandApplies(c, ctx))
    .map((c) => ({ id: c.id, title: commandLabel(c, ctx), shortcut: shortcuts?.[c.id] }))
    .sort((a, b) => recentRank(a.id) - recentRank(b.id))
  const shownCommands = fuzzySort(commands, query, (c) => c.title)
  const allChats: ChatRow[] = results
    ? results.map((r) => ({ id: r.chatId, title: r.title, snippet: r.snippet, lastActiveAt: r.lastActiveAt }))
    : chats
        .filter((c) => !c.archivedAt)
        .map((c) => ({ id: c.id, title: c.title, snippet: null, lastActiveAt: c.lastActiveAt }))
  const shownChats = page === 'chat' ? allChats : allChats.slice(0, TOP_LEVEL_CHATS)
  const runningChats = fuzzySort(
    chats.filter((c) => isBusy(statuses[c.id])),
    query,
    (c) => c.title,
  )
  const newName = query.trim()
  const appearances = fuzzySort(Object.entries(APPEARANCE_NAMES) as [Appearance, string][], query, ([, name]) => name)
  // Models from every connected provider, once you've typed enough to narrow them down.
  const connected = providers.filter((p) => p.connected)
  const shownModels =
    query.trim().length < 2
      ? []
      : fuzzySort(
          connected.flatMap((p) => p.models.map((model) => ({ model, provider: p }))),
          query,
          ({ model }) => `${model.name} ${model.modelId}`,
        ).slice(0, TOP_LEVEL_MODELS)

  const close = (then: () => void): void => {
    closePalette()
    then()
  }
  const pageProviders = fuzzySort(connected, query, (p) => p.name)
  const pageModels = fuzzySort(currentProvider?.models ?? [], query, (m) => `${m.name} ${m.modelId}`)

  return (
    <>
      <CommandInput
        autoFocus
        value={query}
        onValueChange={setQuery}
        placeholder={page ? PAGE_PLACEHOLDER[page] : 'Type a command, model or chat…'}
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
        {!page && shownModels.length > 0 && (
          <CommandGroup heading="Models">
            {shownModels.map(({ model, provider }) => (
              <CommandItem
                key={`${provider.id}:${model.modelId}`}
                value={`model:${provider.id}:${model.modelId}`}
                onSelect={() => close(() => void setModel(model))}
              >
                <CpuIcon />
                <ModelRow model={model} selected={sameModel(model, currentModel)} />
                {connected.length > 1 && (
                  <span className="shrink-0 text-xs text-muted-foreground">{provider.name}</span>
                )}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {page === 'running' && runningChats.length > 0 && (
          <CommandGroup heading="Running chats">
            {runningChats.map((c) => (
              <ChatItem key={c.id} chat={{ ...c, snippet: null }} onSelect={() => close(() => void openChat(c.id))} />
            ))}
          </CommandGroup>
        )}
        {page === 'appearance' && appearances.length > 0 && (
          <CommandGroup heading="Appearance">
            {appearances.map(([appearance, name]) => (
              <CommandItem
                key={appearance}
                value={`appearance:${appearance}`}
                onSelect={() => close(() => void api.settings.update({ appearance }))}
              >
                {APPEARANCE_ICONS[appearance]}
                <span className="flex-1">{name}</span>
                {appearance === ctx.appearance && <CheckIcon className="text-teal" />}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {page === 'shortcuts' && <ShortcutsPage query={query} close={close} />}
        {page === 'rename' && ctx.chat && newName && newName !== ctx.chat.title && (
          <CommandGroup heading="Rename chat">
            {/* Read once, so it can't rename whichever chat is open by the time the click lands. */}
            <CommandItem
              value="rename"
              onSelect={() => {
                const chatId = ctx.chat!.id
                close(() => void api.chats.rename(chatId, newName))
              }}
            >
              <PencilIcon />
              <span className="truncate">Rename to “{newName}”</span>
            </CommandItem>
          </CommandGroup>
        )}
        {(!page || page === 'chat') && shownChats.length > 0 && (
          <CommandGroup heading={results ? 'Matching chats' : page ? 'Chats' : 'Recent chats'}>
            {shownChats.map((c) => (
              <ChatItem key={c.id} chat={c} onSelect={() => close(() => void openChat(c.id))} />
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </>
  )
}

function ChatItem({ chat, onSelect }: { chat: ChatRow; onSelect: () => void }) {
  const status = useChatStatus(chat.id)
  return (
    <CommandItem value={`chat:${chat.id}`} onSelect={onSelect}>
      <MessageSquareIcon />
      <div className="min-w-0 flex-1">
        <div className="truncate">{chat.title}</div>
        {chat.snippet && (
          <div className="truncate text-xs text-muted-foreground">
            <Highlight snippet={chat.snippet} />
          </div>
        )}
      </div>
      <StatusDot status={status ?? undefined} />
      <span className="text-xs text-muted-foreground">
        {isBusy(status) ? STATUS_LABELS[status.type] : timeAgo(chat.lastActiveAt)}
      </span>
    </CommandItem>
  )
}
