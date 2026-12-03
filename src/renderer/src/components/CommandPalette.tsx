import { useState, type ReactNode } from 'react'
import { messageText } from '@shared/message-parts'
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  Building2Icon,
  CheckIcon,
  ClipboardPasteIcon,
  CpuIcon,
  Maximize2Icon,
  MessageSquareIcon,
  PinIcon,
  SettingsIcon,
  SquareIcon,
  SquarePenIcon,
} from 'lucide-react'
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
import { billingNote, modelName, sameModel, timeAgo } from '@/lib/format'
import { useCurrentChat, useCurrentModel, useCurrentProvider, useStore } from '@/lib/store'
import { Highlight } from './Highlight'
import { ModelRow } from './ModelPicker'
import { StatusDot } from './StatusDot'

interface PaletteCommand {
  label: string
  icon: ReactNode
  shortcut?: string
  run: () => void
  /** Keeps the palette open, for commands that switch it to a list. */
  keepOpen?: boolean
}

/** A list the palette can switch to, e.g. "Model: …" opens the models. */
type Page = 'provider' | 'model'

const PAGE_PLACEHOLDER: Record<Page, string> = {
  provider: 'Choose a provider…',
  model: 'Choose a model…',
}

/** ⌘K: jump to any chat (searching titles and messages) or run a command. */
export function CommandPalette() {
  const open = useStore((s) => s.paletteOpen)
  const setOpen = useStore((s) => s.setPaletteOpen)
  const chats = useStore((s) => s.chats)
  const statuses = useStore((s) => s.statuses)
  const currentChatId = useStore((s) => s.currentChatId)
  const messages = useStore((s) => (s.currentChatId ? s.messages[s.currentChatId] : undefined))
  const openChat = useStore((s) => s.openChat)
  const expanded = useStore((s) => s.expanded)
  const providers = useStore((s) => s.providers)
  const setProvider = useStore((s) => s.setProvider)
  const setModel = useStore((s) => s.setModel)
  const archive = useStore((s) => s.archive)
  const currentChat = useCurrentChat()
  const currentModel = useCurrentModel()
  const currentProvider = useCurrentProvider()
  const [query, setQuery] = useState('')
  const [page, setPage] = useState<Page | null>(null)
  const results = useSearch(page ? '' : query)

  const lastReplyMessage = messages?.findLast((m) => m.role === 'assistant' && messageText(m))
  const lastReply = lastReplyMessage && messageText(lastReplyMessage)
  const busy = currentChatId ? statuses[currentChatId] === 'streaming' : false

  const commands: PaletteCommand[] = []
  if (currentProvider) {
    commands.push(
      {
        label: `Provider: ${currentProvider.name}`,
        icon: <Building2Icon />,
        keepOpen: true,
        run: () => openPage('provider'),
      },
      {
        label: `Model: ${modelName(currentProvider.models, currentModel)}`,
        icon: <CpuIcon />,
        keepOpen: true,
        run: () => openPage('model'),
      },
    )
  }
  commands.push(
    { label: 'New chat', icon: <SquarePenIcon />, shortcut: '⌘N', run: () => void openChat(null) },
    {
      label: expanded ? 'Collapse window' : 'Expand window',
      icon: <Maximize2Icon />,
      shortcut: '⌘⇧E',
      run: () => api.window.toggleExpanded(),
    },
    { label: 'Pin or unpin window', icon: <PinIcon />, run: () => api.window.togglePinned() },
    { label: 'Settings', icon: <SettingsIcon />, shortcut: '⌘,', run: () => useStore.setState({ view: 'settings' }) },
  )
  if (lastReply) {
    commands.push({
      label: 'Paste last reply into previous app',
      icon: <ClipboardPasteIcon />,
      shortcut: '⌘↩',
      run: () => void api.window.pasteBack(lastReply),
    })
  }
  if (currentChat) {
    commands.push(
      currentChat.archivedAt
        ? {
            label: 'Unarchive chat',
            icon: <ArchiveRestoreIcon />,
            run: () => void api.chats.unarchive(currentChat.id),
          }
        : { label: 'Archive chat', icon: <ArchiveIcon />, run: () => archive(currentChat) },
    )
  }
  if (busy && currentChatId) {
    commands.push({
      label: 'Stop reply',
      icon: <SquareIcon />,
      shortcut: '⌘.',
      run: () => void api.messages.stop(currentChatId),
    })
  }

  const q = query.trim().toLowerCase()
  const shownCommands = commands.filter((c) => c.label.toLowerCase().includes(q))
  const shownChats = results
    ? results.map((r) => ({ id: r.chatId, title: r.title, snippet: r.snippet, lastActiveAt: r.lastActiveAt }))
    : chats
        .filter((c) => !c.archivedAt)
        .slice(0, 12)
        .map((c) => ({ id: c.id, title: c.title, snippet: null, lastActiveAt: c.lastActiveAt }))

  const close = (then: () => void): void => {
    setOpen(false)
    setQuery('')
    setPage(null)
    then()
  }
  const openPage = (next: Page | null): void => {
    setPage(next)
    setQuery('')
  }
  const matches = (text: string): boolean => text.toLowerCase().includes(q)
  const pageProviders = providers.filter((p) => p.connected && matches(p.name))
  const pageModels = (currentProvider?.models ?? []).filter((m) => matches(`${m.name} ${m.modelId}`))

  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) openPage(null)
      }}
      shouldFilter={false}
      showCloseButton={false}
      className="top-16 translate-y-0 sm:max-w-md"
    >
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder={page ? PAGE_PLACEHOLDER[page] : 'Search chats or type a command…'}
        onKeyDown={(e) => {
          // Backspace on an empty search goes back from a list to the commands.
          if (page && e.key === 'Backspace' && !query) openPage(null)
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
              <CommandItem
                key={c.label}
                value={`command:${c.label}`}
                onSelect={() => (c.keepOpen ? c.run() : close(c.run))}
              >
                {c.icon}
                {c.label}
                {c.shortcut && <CommandShortcut>{c.shortcut}</CommandShortcut>}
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
                  {statuses[c.id] === 'streaming' ? 'Replying…' : timeAgo(c.lastActiveAt)}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  )
}
