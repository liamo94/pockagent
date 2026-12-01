import { useState } from 'react'
import { Maximize2Icon, Minimize2Icon, PinIcon, SquarePenIcon } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { api } from '@/lib/api'
import { hasAnyProvider, useCurrentChat, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { ModelPicker, ProviderPicker } from './ModelPicker'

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

/** The chat's name (double-click to rename) and model, plus new chat, pin and expand. */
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

export function Header() {
  const expanded = useStore((s) => s.expanded)
  const pinned = useStore((s) => s.pinned)
  const view = useStore((s) => s.view)
  const providers = useStore((s) => s.providers)
  const openChat = useStore((s) => s.openChat)
  const showChatControls = view === 'chat' && hasAnyProvider(providers)

  return (
    <header className="drag-region flex h-11 shrink-0 items-center gap-1 border-b px-3">
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        {view === 'settings' ? <span className="font-medium">Settings</span> : <Title />}
        {showChatControls && (
          // The title truncates first; the pickers keep their names readable.
          <div className="flex shrink-0 items-center">
            <ProviderPicker />
            <span className="text-xs text-muted-foreground/50">/</span>
            <ModelPicker />
          </div>
        )}
      </div>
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
