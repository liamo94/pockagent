import { useState, type ReactNode } from 'react'
import {
  ArchiveIcon,
  BookTextIcon,
  ArchiveRestoreIcon,
  Building2Icon,
  ChartColumnIcon,
  CheckIcon,
  ChevronsRightIcon,
  ClipboardListIcon,
  ClipboardPasteIcon,
  ClipboardTypeIcon,
  CopyIcon,
  CpuIcon,
  DownloadIcon,
  EyeOffIcon,
  FileCodeIcon,
  FileTextIcon,
  FolderOpenIcon,
  KeyboardIcon,
  KeyRoundIcon,
  LoaderIcon,
  MailIcon,
  Maximize2Icon,
  MessageSquareIcon,
  MessagesSquareIcon,
  Minimize2Icon,
  MonitorIcon,
  MoonIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PencilIcon,
  PencilLineIcon,
  PinIcon,
  PinOffIcon,
  PlugIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SearchIcon,
  SettingsIcon,
  ShrinkIcon,
  SquareArrowOutUpRightIcon,
  SquareCodeIcon,
  SquareIcon,
  SquarePenIcon,
  StethoscopeIcon,
  FileJsonIcon,
  InfoIcon,
  ScanSearchIcon,
  ScrollTextIcon,
  SunIcon,
  SunMoonIcon,
  Trash2Icon,
  Undo2Icon,
  WandSparklesIcon,
} from 'lucide-react'
import { isBusy, STATUS_LABELS } from '@shared/chat-status'
import { APPEARANCE_NAMES, paletteCommands, type CommandContext, type PaletteCommandId } from '@shared/commands'
import { oneLine } from '@shared/format'
import { fuzzySort } from '@shared/fuzzy'
import { SELECTION_ACTIONS, selectionPreview } from '@shared/selection-actions'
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
import { api, reportErrors } from '@/lib/api'
import { runCommand, useCommandContext } from '@/lib/commands'
import { billingNote, formatShortcut, sameModel, timeAgo } from '@/lib/format'
import { useChatStatus, useCurrentModel, useCurrentProvider, useStore, type PalettePage } from '@/lib/store'
import { Highlight } from './Highlight'
import { ModelRow } from './ModelPicker'
import { ChatInfoPage } from './ChatInfoPage'
import { ShortcutsPage } from './ShortcutsPage'
import { StatusDot } from './StatusDot'

/** Each ⌘K command's icon. A toggle shows what it will do, the way its label does. */
const ICONS: Record<PaletteCommandId, ReactNode | ((ctx: CommandContext) => ReactNode)> = {
  'choose-provider': <Building2Icon />,
  'choose-model': <CpuIcon />,
  'new-chat': <SquarePenIcon />,
  'open-chat': <MessagesSquareIcon />,
  'next-unread-chat': <MailIcon />,
  'running-chats': <LoaderIcon />,
  'reopen-deleted-chat': <Undo2Icon />,
  'toggle-expanded': (ctx) => (ctx.expanded ? <Minimize2Icon /> : <Maximize2Icon />),
  'toggle-sidebar': (ctx) => (ctx.sidebarHidden ? <PanelLeftOpenIcon /> : <PanelLeftCloseIcon />),
  'toggle-pinned': (ctx) => (ctx.pinned ? <PinOffIcon /> : <PinIcon />),
  'hide-window': <EyeOffIcon />,
  'open-settings': <SettingsIcon />,
  'show-shortcuts': <KeyboardIcon />,
  'choose-appearance': <SunMoonIcon />,
  'add-api-key': <KeyRoundIcon />,
  'connect-claude-code': <PlugIcon />,
  'refresh-models': <RefreshCwIcon />,
  'open-data-folder': <FolderOpenIcon />,
  'copy-diagnostics': <StethoscopeIcon />,
  'copy-last-request': <FileJsonIcon />,
  'open-inspector': <ScanSearchIcon />,
  'open-usage': <ChartColumnIcon />,
  'paste-last-reply': <ClipboardPasteIcon />,
  'paste-last-reply-plain': <ClipboardTypeIcon />,
  'paste-last-code-block': <SquareCodeIcon />,
  'copy-last-reply': <CopyIcon />,
  'copy-last-code-block': <FileCodeIcon />,
  'copy-chat-markdown': <FileTextIcon />,
  'export-chat': <DownloadIcon />,
  'open-in-editor': <SquareArrowOutUpRightIcon />,
  'regenerate-reply': <RotateCcwIcon />,
  'continue-reply': <ChevronsRightIcon />,
  'edit-last-message': <PencilIcon />,
  'find-in-chat': <SearchIcon />,
  'chat-info': <InfoIcon />,
  'edit-system-prompt': <ScrollTextIcon />,
  'run-prompt': <BookTextIcon />,
  'rename-chat': <PencilLineIcon />,
  'archive-chat': <ArchiveIcon />,
  'unarchive-chat': <ArchiveRestoreIcon />,
  'delete-chat': <Trash2Icon />,
  'copy-summary': <ClipboardListIcon />,
  'compact-chat': <ShrinkIcon />,
  'stop-reply': <SquareIcon />,
}

const commandIcon = (id: PaletteCommandId, ctx: CommandContext): ReactNode => {
  const icon = ICONS[id]
  return typeof icon === 'function' ? icon(ctx) : icon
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
  info: 'Search chat info…',
  prompt: 'Run a saved prompt…',
  act: 'What should I do with it?',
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
      // The dialog gives focus back to where it was (the composer) as it closes. A command that
      // moved it, like Find in chat or Edit last message, keeps it.
      onCloseAutoFocus={(e) => {
        if (document.activeElement && document.activeElement !== document.body) e.preventDefault()
      }}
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
  const prompts = useStore((s) => s.prompts)
  const runPrompt = useStore((s) => s.runPrompt)
  const selection = useStore((s) => s.selection)
  const actOnSelection = useStore((s) => s.actOnSelection)
  const translateTo = useStore((s) => s.settings?.translateTo ?? 'English')
  const currentModel = useCurrentModel()
  const currentProvider = useCurrentProvider()
  const ctx = useCommandContext()
  const shortcuts = useStore((s) => s.settings?.windowShortcuts)
  const recent = useStore((s) => s.recentCommands)
  const addRecentCommand = useStore((s) => s.addRecentCommand)
  // Rename starts from the current name, so a small fix is a small edit.
  const [query, setQuery] = useState(page === 'rename' ? (ctx.chat?.title ?? '') : '')
  const results = useSearch(!page || page === 'chat' ? query : '')

  const shownCommands = paletteCommands(ctx, recent, query)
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
  const renaming = page === 'rename' ? ctx.chat : null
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
  // Saved prompts: all of them on their page, and at the top level once you've typed enough.
  const pagePrompts = fuzzySort(prompts, query, (p) => p.name)
  const shownPrompts =
    page === 'prompt' ? pagePrompts : !page && query.trim().length >= 2 ? pagePrompts.slice(0, 3) : []
  const actions = page === 'act' ? fuzzySort(SELECTION_ACTIONS, query, (a) => a.title({ translateTo })) : []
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
          // Backspace on an empty search goes back from a list to the commands. Not from the
          // selection's actions: the commands have no way back to them.
          if (page && page !== 'act' && e.key === 'Backspace' && !query) openPalette(null)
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
                {commandIcon(c.id, ctx)}
                {c.label}
                {shortcuts?.[c.id] && <CommandShortcut>{formatShortcut(shortcuts[c.id]!)}</CommandShortcut>}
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
        {page === 'act' && selection && (
          <div className="truncate px-3 pt-2 pb-1 text-xs text-muted-foreground" title={selection.text}>
            “{selectionPreview(selection.text)}”
          </div>
        )}
        {page === 'act' && actions.length > 0 && (
          <CommandGroup heading="Actions">
            {actions.map((a) => (
              <CommandItem
                key={a.id}
                value={`act:${a.id}`}
                onSelect={() => close(() => reportErrors(actOnSelection({ kind: 'action', action: a })))}
              >
                <WandSparklesIcon />
                {a.title({ translateTo })}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {page === 'act' && pagePrompts.length > 0 && (
          <CommandGroup heading="Saved prompts">
            {pagePrompts.map((p) => (
              <CommandItem
                key={p.id}
                value={`act-prompt:${p.id}`}
                onSelect={() => close(() => reportErrors(actOnSelection({ kind: 'prompt', prompt: p })))}
              >
                <BookTextIcon />
                <span className="truncate">{p.name}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {shownPrompts.length > 0 && (
          <CommandGroup heading="Saved prompts">
            {shownPrompts.map((p) => (
              <CommandItem key={p.id} value={`prompt:${p.id}`} onSelect={() => close(() => reportErrors(runPrompt(p)))}>
                <BookTextIcon />
                <div className="min-w-0 flex-1">
                  <div className="truncate">{p.name}</div>
                  <div className="truncate text-xs text-muted-foreground">{oneLine(p.text)}</div>
                </div>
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
        {page === 'info' && <ChatInfoPage query={query} close={close} />}
        {renaming && newName && newName !== renaming.title && (
          <CommandGroup heading="Rename chat">
            <CommandItem value="rename" onSelect={() => close(() => void api.chats.rename(renaming.id, newName))}>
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
