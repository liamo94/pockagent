import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowLeftIcon,
  ArrowLeftRightIcon,
  BookTextIcon,
  BookmarkPlusIcon,
  Building2Icon,
  CameraIcon,
  ChartColumnIcon,
  BracesIcon,
  CheckIcon,
  ColumnsIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsRightIcon,
  ClipboardIcon,
  ClipboardListIcon,
  ClipboardPasteIcon,
  ClipboardTypeIcon,
  CopyIcon,
  CpuIcon,
  DownloadIcon,
  EyeIcon,
  EyeOffIcon,
  FileCodeIcon,
  FileJsonIcon,
  FileTextIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  GlobeIcon,
  InfoIcon,
  KeyRoundIcon,
  BrainIcon,
  DramaIcon,
  GitForkIcon,
  KeyboardIcon,
  LightbulbIcon,
  LoaderIcon,
  LockKeyholeIcon,
  RotateCcwKeyIcon,
  MailIcon,
  Maximize2Icon,
  MessageCircleDashedIcon,
  MessageSquareIcon,
  MessageSquarePlusIcon,
  MessagesSquareIcon,
  Minimize2Icon,
  MonitorIcon,
  MoonIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PaperclipIcon,
  PencilIcon,
  PencilLineIcon,
  PinIcon,
  PinOffIcon,
  PlugIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  ScanSearchIcon,
  ScrollTextIcon,
  SearchIcon,
  SettingsIcon,
  ShrinkIcon,
  SquareArrowOutUpRightIcon,
  SquareCodeIcon,
  SquareIcon,
  SquarePenIcon,
  StethoscopeIcon,
  SunIcon,
  SunMoonIcon,
  Trash2Icon,
  Undo2Icon,
  XIcon,
  WifiOffIcon,
} from 'lucide-react'
import { isBusy, STATUS_LABELS } from '@shared/chat-status'
import { currentMessages } from '@shared/command-context'
import { APPEARANCE_NAMES, paletteCommands, type CommandContext, type PaletteCommandId } from '@shared/commands'
import { oneLine } from '@shared/format'
import { fuzzyScore, fuzzySort } from '@shared/fuzzy'
import { rerunTarget } from '@shared/message-actions'
import { siteOf, typedUrl } from '@shared/pages'
import { levelToSend, thinkingLevels, thinkingName } from '@shared/reasoning'
import { isListed } from '@shared/recent-chats'
import { sameShape, savedShapes, shapeFieldNames } from '@shared/structured'
import type { Appearance, ModelRef, ReplyFormat } from '@shared/types'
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
import { addLink } from '@/lib/attach'
import { runCommand, useCommandContext } from '@/lib/commands'
import { billingNote, formatShortcut, sameModel, timeAgo } from '@/lib/format'
import {
  useChatStatus,
  useCurrentModel,
  useCurrentModelInfo,
  useCurrentPersona,
  useCurrentProvider,
  useCurrentReasoning,
  useStore,
  type PalettePage,
} from '@/lib/store'
import { Highlight } from './Highlight'
import { ModelRow, PersonaRow, ThinkingRow, useModelFit } from './ModelPicker'
import { ChatInfoPage } from './ChatInfoPage'
import { ShortcutsPage } from './ShortcutsPage'
import { StatusDot } from './StatusDot'

/** Each ⌘K command's icon. A toggle shows what it will do, the way its label does. */
const ICONS: Record<PaletteCommandId, ReactNode | ((ctx: CommandContext) => ReactNode)> = {
  'choose-provider': <Building2Icon />,
  'previous-model': <ArrowLeftRightIcon />,
  'choose-model': <CpuIcon />,
  'choose-thinking': <LightbulbIcon />,
  'choose-persona': <DramaIcon />,
  remember: <BrainIcon />,
  'toggle-chat-memory': <BrainIcon />,
  'rerun-with-model': <RotateCcwIcon />,
  'side-by-side': <ColumnsIcon />,
  'previous-branch': <ChevronLeftIcon />,
  'next-branch': <ChevronRightIcon />,
  'delete-version': <Trash2Icon />,
  'fork-chat': <GitForkIcon />,
  'move-to-new-chat': <MessageSquarePlusIcon />,
  'pin-note': <PinIcon />,
  'show-pins': <PinIcon />,
  'new-chat': <SquarePenIcon />,
  'new-temporary-chat': <MessageCircleDashedIcon />,
  'keep-chat': <BookmarkPlusIcon />,
  'open-chat': <MessagesSquareIcon />,
  'next-unread-chat': <MailIcon />,
  'running-chats': <LoaderIcon />,
  'reopen-deleted-chat': <Undo2Icon />,
  'toggle-expanded': (ctx) => (ctx.expanded ? <Minimize2Icon /> : <Maximize2Icon />),
  'toggle-sidebar': (ctx) => (ctx.sidebarHidden ? <PanelLeftOpenIcon /> : <PanelLeftCloseIcon />),
  'toggle-pinned': (ctx) => (ctx.pinned ? <PinOffIcon /> : <PinIcon />),
  'hide-window': <EyeOffIcon />,
  'open-settings': <SettingsIcon />,
  'back-to-chat': <ArrowLeftIcon />,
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
  'paste-last-reply-markdown': <ClipboardPasteIcon />,
  'paste-last-reply-plain': <ClipboardTypeIcon />,
  'paste-last-code-block': <SquareCodeIcon />,
  'copy-last-reply': <CopyIcon />,
  'toggle-composer-preview': <EyeIcon />,
  'copy-last-reply-markdown': <CopyIcon />,
  'copy-last-reply-plain': <ClipboardTypeIcon />,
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
  'show-recovery-code': <LockKeyholeIcon />,
  'new-recovery-code': <RotateCcwKeyIcon />,
  'toggle-local-only': <WifiOffIcon />,
  'attach-clipboard': <ClipboardIcon />,
  'attach-file': <PaperclipIcon />,
  'attach-screenshot': <CameraIcon />,
  'attach-page': <GlobeIcon />,
  'attach-folder': <FolderPlusIcon />,
  'choose-shape': <BracesIcon />,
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
  thinking: 'Choose how hard it thinks…',
  rerun: 'Rerun the reply with…',
  shape: 'Ask for a reply shaped as…',
  alongside: 'Answer side by side with…',
  persona: 'Choose a persona…',
  pins: 'Search what’s pinned…',
  chat: 'Search chats…',
  running: 'Search running chats…',
  rename: 'New name…',
  appearance: 'Choose an appearance…',
  shortcuts: 'Search shortcuts…',
  info: 'Search chat info…',
  prompt: 'Run a saved prompt…',
  link: 'Paste or type a link…',
}

/** How many chats and models the top level shows; "Open chat…" lists every chat. */
const TOP_LEVEL_CHATS = 5
const TOP_LEVEL_MODELS = 5

interface ChatRow {
  id: string
  title: string
  snippet: string | null
  /** The message a search hit is from, to show its branch and select it. */
  messageId?: string | null
  lastActiveAt: number
  archived?: boolean
}

/** Writes the selected reply (else the last) again with `model`, as another version. */
function rerunWith(model: ModelRef): void {
  const state = useStore.getState()
  const target = rerunTarget(currentMessages(state), state.selectedMessageId)
  if (!target) return
  const ref = { providerId: model.providerId, modelId: model.modelId }
  reportErrors(api.messages.regenerate(target.chatId, target.id, ref).then(() => state.focusComposer()))
}

/** Opens a chat, or a search hit's message in it, on its own branch if that isn't the one on screen. */
async function openRow(row: ChatRow): Promise<void> {
  const { openChat, showMessage } = useStore.getState()
  if (row.messageId) await api.messages.reveal(row.id, row.messageId).catch(() => {})
  await openChat(row.id)
  if (row.messageId) showMessage(row.messageId)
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
  const setReasoning = useStore((s) => s.setReasoning)
  const setPersona = useStore((s) => s.setPersona)
  const setAlongside = useStore((s) => s.setAlongside)
  const alongsideModel = useStore((s) => s.alongside[s.currentChatId ?? ''] ?? null)
  const personas = useStore((s) => s.personas)
  const currentPersona = useCurrentPersona()
  const currentModelInfo = useCurrentModelInfo()
  // As the composer's picker shows it: the level it's sent at.
  const currentReasoning = levelToSend(useCurrentReasoning(), currentModelInfo ?? undefined)
  const prompts = useStore((s) => s.prompts)
  const runPrompt = useStore((s) => s.runPrompt)
  const currentModel = useCurrentModel()
  const fit = useModelFit()
  const currentProvider = useCurrentProvider()
  const ctx = useCommandContext()
  const shortcuts = useStore((s) => s.settings?.windowShortcuts)
  const recent = useStore((s) => s.recentCommands)
  const addRecentCommand = useStore((s) => s.addRecentCommand)
  // Rename starts from the current name, so a small fix is a small edit.
  const [query, setQuery] = useState(page === 'rename' ? (ctx.chat?.title ?? '') : '')
  const results = useSearch(!page || page === 'chat' ? query : '')
  const input = useRef<HTMLInputElement>(null)
  // Attach page… starts from a link on the clipboard, selected, so typing replaces it.
  useEffect(() => {
    if (page !== 'link') return
    void api.clipboard.link().then((link) => {
      if (!link || input.current?.value) return
      setQuery(link)
      requestAnimationFrame(() => input.current?.select())
    })
  }, [page])

  const shownCommands = paletteCommands(ctx, recent, query)
  const allChats: ChatRow[] = results
    ? results.map((r) => ({
        id: r.chatId,
        title: r.title,
        snippet: r.snippet,
        messageId: r.messageId,
        lastActiveAt: r.lastActiveAt,
        archived: r.archived,
      }))
    : chats.filter(isListed).map((c) => ({ id: c.id, title: c.title, snippet: null, lastActiveAt: c.lastActiveAt }))
  const shownChats = page === 'chat' ? allChats : allChats.slice(0, TOP_LEVEL_CHATS)
  const runningChats = fuzzySort(
    chats.filter((c) => isBusy(statuses[c.id])),
    query,
    (c) => c.title,
  )
  const newName = query.trim()
  const link = page === 'link' ? typedUrl(query) : null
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
  const pageProviders = fuzzySort(connected, query, (p) => p.name)
  const pageModels = fuzzySort(currentProvider?.models ?? [], query, (m) => `${m.name} ${m.modelId}`)
  const pageLevels = fuzzySort(thinkingLevels(currentModelInfo), query, thinkingName)
  const pagePersonas = fuzzySort(personas, query, (p) => p.name)
  // The shape the message you're writing asks for (6.34): from your saved prompts', for this message only.
  const shapes = savedShapes(prompts)
  const pageShapes = fuzzySort(shapes, query, (f) => f.name)
  const draftFormat = useStore((s) => s.drafts[s.currentChatId ?? '']?.format ?? null)
  const setDraftFormat = (format: ReplyFormat | null): void =>
    useStore.getState().updateDraft(useStore.getState().currentChatId, (draft) => ({ ...draft, format }))
  const chatPins = useStore((s) => (s.currentChatId ? s.pins[s.currentChatId] : undefined))
  const pagePins = fuzzySort(chatPins ?? [], query, (p) => `${p.name} ${p.text}`)
  const setPinEditor = useStore((s) => s.setPinEditor)

  return (
    <>
      <CommandInput
        ref={input}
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
        <CommandEmpty>
          {page === 'link' ? 'A link to a web page, like example.com/post.' : 'Nothing found.'}
        </CommandEmpty>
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
                <ModelRow model={m} selected={sameModel(m, currentModel)} note={fit(m)} />
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {page === 'pins' && (
          <CommandGroup heading="Pinned">
            {pagePins.map((p) => (
              <CommandItem
                key={p.id}
                value={`pin:${p.id}`}
                onSelect={() => setPinEditor({ chatId: p.chatId, pinId: p.id })}
              >
                <PinIcon />
                <div className="min-w-0 flex-1">
                  <div className="truncate">{p.name}</div>
                  <div className="truncate text-xs text-muted-foreground">{oneLine(p.text)}</div>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {page === 'persona' && (
          <CommandGroup heading="Persona">
            {fuzzyScore(query, 'None') !== null && (
              <CommandItem value="persona:none" onSelect={() => close(() => void setPersona(null))}>
                <PersonaRow persona={null} selected={!currentPersona} />
              </CommandItem>
            )}
            {pagePersonas.map((p) => (
              <CommandItem key={p.id} value={`persona:${p.id}`} onSelect={() => close(() => void setPersona(p.id))}>
                <PersonaRow persona={p} selected={p.id === currentPersona?.id} />
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {page === 'alongside' && (
          <CommandGroup heading="Side by side with">
            {alongsideModel && fuzzyScore(query, 'Off') !== null && (
              <CommandItem value="alongside:off" onSelect={() => close(() => setAlongside(null))}>
                <XIcon />
                Off: one reply at a time
              </CommandItem>
            )}
            {fuzzySort(
              connected.flatMap((p) => p.models).filter((m) => !sameModel(m, currentModel)),
              query,
              (m) => `${m.name} ${m.modelId}`,
            ).map((m) => (
              <CommandItem
                key={`${m.providerId}/${m.modelId}`}
                value={`alongside:${m.providerId}/${m.modelId}`}
                onSelect={() => close(() => setAlongside({ providerId: m.providerId, modelId: m.modelId }))}
              >
                <ModelRow model={m} selected={sameModel(m, alongsideModel)} />
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {page === 'shape' && (
          <CommandGroup heading="Reply shape, for this message">
            {draftFormat && fuzzyScore(query, 'None') !== null && (
              <CommandItem value="shape:none" onSelect={() => close(() => setDraftFormat(null))}>
                <XIcon />
                None: an ordinary reply
              </CommandItem>
            )}
            {pageShapes.map((format) => (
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
                {sameShape(format, draftFormat) && <CheckIcon className="text-teal" />}
              </CommandItem>
            ))}
            {shapes.length === 0 && (
              <CommandItem value="shape:none-saved" disabled>
                No saved prompt has a reply shape yet. Give one a shape in Settings → Saved prompts.
              </CommandItem>
            )}
          </CommandGroup>
        )}
        {page === 'rerun' && (
          <CommandGroup heading="Rerun with model">
            {fuzzySort(
              connected.flatMap((p) => p.models),
              query,
              (m) => `${m.name} ${m.modelId}`,
            ).map((m) => (
              <CommandItem
                key={`${m.providerId}/${m.modelId}`}
                value={`rerun:${m.providerId}/${m.modelId}`}
                onSelect={() => close(() => rerunWith(m))}
              >
                <ModelRow model={m} selected={false} />
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {page === 'thinking' && (
          <CommandGroup heading="Thinking">
            {pageLevels.map((level) => (
              <CommandItem
                key={level}
                value={`thinking:${level}`}
                onSelect={() => close(() => void setReasoning(level))}
              >
                <ThinkingRow level={level} selected={level === currentReasoning} />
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
                <ModelRow model={model} selected={sameModel(model, currentModel)} note={fit(model)} />
                {connected.length > 1 && (
                  <span className="shrink-0 text-xs text-muted-foreground">{provider.name}</span>
                )}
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
        {link && (
          <CommandGroup heading="Attach page">
            <CommandItem
              value="attach-page"
              onSelect={() => close(() => void addLink(link, useStore.getState().currentChatId))}
            >
              <GlobeIcon />
              <span className="truncate">Attach the page from {siteOf(link)}</span>
            </CommandItem>
          </CommandGroup>
        )}
        {(!page || page === 'chat') && shownChats.length > 0 && (
          <CommandGroup heading={results ? 'Matching chats' : page ? 'Chats' : 'Recent chats'}>
            {shownChats.map((c) => (
              <ChatItem key={c.id} chat={c} onSelect={() => close(() => void openRow(c))} />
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
      {chat.archived && <ArchiveIcon aria-label="Archived" className="size-3 text-muted-foreground" />}
      <StatusDot status={status ?? undefined} />
      <span className="text-xs text-muted-foreground">
        {isBusy(status) ? STATUS_LABELS[status.type] : timeAgo(chat.lastActiveAt)}
      </span>
    </CommandItem>
  )
}
