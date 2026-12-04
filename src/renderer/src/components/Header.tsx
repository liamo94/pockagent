import { useState } from 'react'
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  LoaderCircleIcon,
  Maximize2Icon,
  Minimize2Icon,
  PinIcon,
  SquarePenIcon,
} from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { api } from '@/lib/api'
import { isBusy } from '@shared/chat-status'
import { hasAnyProvider, useCurrentChat, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'

function IconButton({
  label,
  onClick,
  active,
  children,
}: {
  label: string
  onClick: () => void
  active?: boolean
  children: React.ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onClick={onClick}
          className={cn(
            'rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground',
            active && 'text-teal hover:text-teal',
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/** The chat's name (double-click to rename), plus new chat, pin and expand. The model is picked in the composer. */
function Title() {
  const chat = useCurrentChat()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')

  if (!chat) return <span className="truncate font-medium">New chat</span>
  if (editing) {
    const save = (): void => {
      setEditing(false)
      if (draft.trim() && draft !== chat.title) void api.chats.rename(chat.id, draft)
    }
    return (
      <input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) save()
          if (e.key === 'Escape') {
            e.stopPropagation()
            setEditing(false)
          }
        }}
        className="min-w-0 flex-1 rounded border bg-card px-1.5 py-0.5 font-medium outline-none"
      />
    )
  }
  return (
    <span
      role="button"
      title="Double-click to rename"
      className="truncate font-medium"
      onDoubleClick={() => {
        setDraft(chat.title)
        setEditing(true)
      }}
    >
      {chat.title}
    </span>
  )
}

/** The small window has no chat list, so replies running in other chats show here, one click away. */
function RunningChats() {
  const chats = useStore((s) => s.chats)
  const statuses = useStore((s) => s.statuses)
  const currentChatId = useStore((s) => s.currentChatId)
  const openChat = useStore((s) => s.openChat)
  const running = chats.filter((c) => c.id !== currentChatId && isBusy(statuses[c.id]))
  if (running.length === 0) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <LoaderCircleIcon className="size-3 animate-spin" />
          {running.length} running
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {running.map((c) => (
          <DropdownMenuItem key={c.id} onSelect={() => void openChat(c.id)}>
            <span className="max-w-56 truncate">{c.title}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function Header() {
  const expanded = useStore((s) => s.expanded)
  const pinned = useStore((s) => s.pinned)
  const view = useStore((s) => s.view)
  const providers = useStore((s) => s.providers)
  const openChat = useStore((s) => s.openChat)
  const archive = useStore((s) => s.archive)
  const chat = useCurrentChat()
  const showChatControls = view === 'chat' && hasAnyProvider(providers)

  return (
    <header className="drag-region flex h-11 shrink-0 items-center gap-1 border-b px-3">
      <div className="flex min-w-0 flex-1 items-center">
        {view === 'settings' ? <span className="font-medium">Settings</span> : <Title />}
      </div>
      {showChatControls && !expanded && <RunningChats />}
      {showChatControls &&
        chat &&
        (chat.archivedAt ? (
          <IconButton label="Unarchive" onClick={() => void api.chats.unarchive(chat.id)}>
            <ArchiveRestoreIcon className="size-4" />
          </IconButton>
        ) : (
          <IconButton label="Archive: move out of the chat list" onClick={() => archive(chat)}>
            <ArchiveIcon className="size-4" />
          </IconButton>
        ))}
      {showChatControls && (
        <IconButton label="New chat (⌘N)" onClick={() => void openChat(null)}>
          <SquarePenIcon className="size-4" />
        </IconButton>
      )}
      <IconButton
        label={pinned ? 'Unpin: hide when you click away' : 'Pin: stay open when you click away'}
        active={pinned}
        onClick={() => api.window.togglePinned()}
      >
        <PinIcon className={cn('size-4', pinned && 'fill-current')} />
      </IconButton>
      <IconButton label={expanded ? 'Collapse (⌘⇧E)' : 'Expand (⌘⇧E)'} onClick={() => api.window.toggleExpanded()}>
        {expanded ? <Minimize2Icon className="size-4" /> : <Maximize2Icon className="size-4" />}
      </IconButton>
    </header>
  )
}
