import { useEffect, useRef, useState, type HTMLAttributes } from 'react'
import { useShallow } from 'zustand/react/shallow'
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowLeftIcon,
  HardDriveDownloadIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  FolderIcon,
  FolderOpenIcon,
  GhostIcon,
  Maximize2Icon,
  Minimize2Icon,
  PinIcon,
  SquarePenIcon,
  WifiOffIcon,
  XIcon,
} from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Spinner } from '@/components/ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useInlineEdit } from '@/hooks/useInlineEdit'
import { api } from '@/lib/api'
import { runCommand, useShortcutHint } from '@/lib/commands'
import { isBusy } from '@shared/chat-status'
import { currentFolder, historySteps } from '@shared/command-context'
import { folderName, shortPath } from '@shared/folders'
import { projectOf } from '@shared/projects'
import { describeTotal, totalLabel, totalUsage } from '@shared/usage-display'
import { hasAnyProvider, useCurrentChat, useCurrentMessages, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { InlineEdit } from './InlineEdit'

function IconButton({
  label,
  onClick,
  active,
  disabled,
  className,
  children,
}: {
  label: string
  onClick: () => void
  active?: boolean
  disabled?: boolean
  className?: string
  children: React.ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onClick={onClick}
          disabled={disabled}
          className={cn(
            'rounded-md p-1.5 text-muted-foreground hover:bg-muted active:bg-pressed hover:text-foreground disabled:pointer-events-none disabled:opacity-40',
            active && 'text-brand hover:text-brand',
            className,
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/**
 * Moves the window when you drag the title. It can't be part of the header's drag area, which
 * would swallow the double-click that renames the chat, so it moves the window itself, once the
 * pointer has gone a few points: a click or a double-click still reaches the title.
 */
function useTitleDrag(): HTMLAttributes<HTMLElement> {
  const from = useRef<{ x: number; y: number; moving: boolean } | null>(null)
  const stop = (): void => void (from.current = null)
  return {
    onPointerDown: (e) => {
      if (e.button !== 0) return
      from.current = { x: e.clientX, y: e.clientY, moving: false }
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e) => {
      const start = from.current
      if (!start) return
      if (!start.moving) {
        // Until the window moves, the pointer's place in it is how far it's gone.
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4) return
        start.moving = true
        api.window.startDrag()
      }
      api.window.drag()
    },
    onPointerUp: stop,
    onPointerCancel: stop,
  }
}

/** The chat's name (double-click to rename, drag to move the window), plus new chat, pin and expand. The model is picked in the composer. */
function Title() {
  const chat = useCurrentChat()
  const temporary = useStore((s) => s.draftTemporary)
  const drag = useTitleDrag()
  const rename = useInlineEdit(chat?.title ?? '', (title) => {
    if (chat) void api.chats.rename(chat.id, title)
  })

  // The window's heading for VoiceOver (12.32), not a button: Tab can't reach it, and a press does
  // nothing. ⌘K's Rename chat… renames it from the keyboard.
  if (!chat)
    return (
      <span role="heading" aria-level={1} className="truncate font-medium">
        {temporary ? 'Temporary chat' : 'New chat'}
      </span>
    )
  if (rename.draft !== null) {
    return <InlineEdit edit={rename} autoFocus className="min-w-0 flex-1 px-1.5 py-0.5 font-medium" />
  }
  return (
    <span
      role="heading"
      aria-level={1}
      title="Double-click to rename"
      className="truncate font-medium"
      onDoubleClick={rename.start}
      {...drag}
    >
      {chat.title}
    </span>
  )
}

/** Says local-only mode is on (7.6): only models on this Mac or your network. Clicking it turns it off. */
function LocalOnlyChip() {
  const on = useStore((s) => s.settings?.localOnly)
  if (!on) return null
  return (
    <button
      type="button"
      title="Only models on this Mac or your network, and nothing sent over the internet. Click to turn it off"
      onClick={() => runCommand('toggle-local-only')}
      className="ml-2 flex shrink-0 items-center gap-1 rounded-full border border-brand/60 px-2 py-0.5 text-2xs text-brand [app-region:no-drag]"
    >
      <WifiOffIcon className="size-3" /> Local only
    </button>
  )
}

/**
 * Temporary chats (7.2). A new chat has a switch to make it one before you send; a temporary
 * chat says it is, with Keep to save it for good. It's in memory only, and gone once you leave it.
 */
function TemporaryChip() {
  const chat = useCurrentChat()
  const draftTemporary = useStore((s) => s.draftTemporary)
  const setDraftTemporary = useStore((s) => s.setDraftTemporary)
  const hint = useShortcutHint('new-temporary-chat')
  const about = 'Kept in memory only, never saved, and gone once you leave it'
  const chip = 'ml-2 flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-2xs [app-region:no-drag]'
  if (chat && !chat.temporary) return null
  if (chat)
    return (
      <>
        <span title={about} className={cn(chip, 'border-dashed border-brand/60 text-brand')}>
          <GhostIcon className="size-3" /> Temporary
        </span>
        <IconButton label="Keep this chat: save it to your chats" onClick={() => runCommand('keep-chat')}>
          <HardDriveDownloadIcon className="size-4" />
        </IconButton>
      </>
    )
  return (
    <button
      type="button"
      aria-pressed={draftTemporary}
      title={`${about}${hint}`}
      onClick={() => {
        setDraftTemporary(!draftTemporary)
        useStore.getState().focusComposer()
      }}
      className={cn(
        chip,
        draftTemporary
          ? 'border-dashed border-brand/60 text-brand'
          : 'text-muted-foreground hover:bg-muted active:bg-pressed hover:text-foreground',
      )}
    >
      <GhostIcon className="size-3" /> Temporary
    </button>
  )
}

/**
 * The folder the chat is linked to (8.1), its working folder, by name. Clicking it opens Link
 * folder… in ⌘K to change or unlink it. A folder since moved or deleted says so. A new chat
 * without one offers it, "Folder" (Liam's list), so you can say what it's about before you send.
 */
function FolderChip() {
  const folder = useStore(currentFolder)
  const home = useStore((s) => s.home)
  const isNew = useStore((s) => !s.currentChatId)
  // A folder in a project shows the project's name (8.6).
  const project = useStore((s) => projectOf(folder, s.projects))
  const missing = useMissingFolder(folder)
  if (!folder) {
    if (!isNew) return null
    return (
      <button
        type="button"
        aria-label="Link a folder"
        title="Link a folder this chat is about: the model gets its name and the names of its files"
        onClick={() => runCommand('link-folder')}
        className="ml-2 flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-2xs text-muted-foreground [app-region:no-drag] hover:bg-muted active:bg-pressed hover:text-foreground"
      >
        <FolderIcon className="size-3 shrink-0" /> Folder
      </button>
    )
  }
  const path = shortPath(folder, home)
  const where = project ? `Project ${project.name}, in ${path}` : path
  return (
    <button
      type="button"
      aria-label={`${project ? '' : 'Folder: '}${where}${missing ? ', missing' : ''}`}
      title={missing ? `${path} is missing: moved or deleted. Click to link another.` : `${where}. Click to change.`}
      onClick={() => runCommand('link-folder')}
      className={cn(
        'ml-2 flex min-w-0 shrink items-center gap-1 rounded-full border px-2 py-0.5 text-2xs [app-region:no-drag]',
        missing
          ? 'border-dashed border-destructive/60 text-destructive'
          : 'text-muted-foreground hover:bg-muted active:bg-pressed hover:text-foreground',
      )}
    >
      {project ? <FolderOpenIcon className="size-3 shrink-0" /> : <FolderIcon className="size-3 shrink-0" />}
      <span className="max-w-32 truncate">{project?.name ?? folderName(folder)}</span>
    </button>
  )
}

/** Whether `folder` is gone, checked each time it changes. False until main has looked. */
function useMissingFolder(folder: string | null): boolean {
  const [checked, setChecked] = useState<{ folder: string; missing: boolean } | null>(null)
  useEffect(() => {
    if (!folder) return
    let current = true
    void api.folders.find(folder, null).then(
      (found) => current && setChecked({ folder, missing: found === null }),
      () => {},
    )
    return () => {
      current = false
    }
  }, [folder])
  return checked?.folder === folder && checked.missing
}

/**
 * What the open chat has cost so far, or its tokens on a plan, while you hover the title, the
 * buttons or where it is (the rest of the header is for dragging, which gets no hover). The
 * tooltip breaks it down.
 */
function ChatCost() {
  const messages = useCurrentMessages()
  const total = totalUsage(messages.map((m) => m.usage))
  const label = totalLabel(total)
  if (!label) return null
  return (
    <span
      title={describeTotal(total)}
      className="ml-2 shrink-0 text-2xs text-muted-foreground tabular-nums opacity-0 transition-opacity [app-region:no-drag] group-hover/header:opacity-100"
    >
      {label}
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
          className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted active:bg-pressed hover:text-foreground"
        >
          <Spinner className="size-3" />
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

/**
 * ‹ and › (11.9): Back and Forward through the chats you've opened, dimmed on a side with nowhere
 * to go. Always there (12.28), so the title doesn't move when there's first somewhere to go.
 */
function HistoryArrows() {
  const { backTo, forwardTo } = useStore(useShallow(historySteps))
  const backHint = useShortcutHint('back-to-chat')
  const forwardHint = useShortcutHint('go-forward')
  return (
    <div className="mr-1 flex shrink-0 items-center">
      <IconButton
        label={backTo === null ? 'Back' : `Back to “${backTo}”${backHint}`}
        disabled={backTo === null}
        onClick={() => runCommand('back-to-chat')}
        className="p-1"
      >
        <ChevronLeftIcon className="size-4" />
      </IconButton>
      <IconButton
        label={forwardTo === null ? 'Forward' : `Forward to “${forwardTo}”${forwardHint}`}
        disabled={forwardTo === null}
        onClick={() => runCommand('go-forward')}
        className="p-1"
      >
        <ChevronRightIcon className="size-4" />
      </IconButton>
    </div>
  )
}

/** The pages that cover the chat, by the name the title bar gives them. */
const PAGE_TITLES = { settings: 'Settings', inspector: 'Inspector', usage: 'Usage', 'tool-log': 'Tool log' } as const

/**
 * A page that covers the chat has its way back beside its name, in the title bar (12.24), where
 * Settings, Usage, the inspector and the tool log each had a "Back to chat" link of their own.
 */
function PageTitle({ title }: { title: string }) {
  const backHint = useShortcutHint('back-to-chat')
  return (
    <>
      <IconButton
        label={`Back to chat${backHint || ' (esc)'}`}
        onClick={() => runCommand('back-to-chat')}
        className="mr-1 p-1"
      >
        <ArrowLeftIcon className="size-4" />
      </IconButton>
      <span className="font-medium">{title}</span>
    </>
  )
}

export function Header() {
  const expanded = useStore((s) => s.expanded)
  const pinned = useStore((s) => s.pinned)
  const view = useStore((s) => s.view)
  const providers = useStore((s) => s.providers)
  const chat = useCurrentChat()
  // Not during the welcome's steps (12.16), which have no chat yet.
  const welcome = useStore((s) => s.welcome)
  const showChatControls = view === 'chat' && hasAnyProvider(providers) && welcome === null
  const newChatHint = useShortcutHint('new-chat')
  const sidebarShows = useStore((s) => s.expanded && !s.sidebarHidden)
  const expandHint = useShortcutHint('toggle-expanded')
  // Every icon button's tooltip names its shortcut, when it has one (12.11).
  const archiveHint = useShortcutHint('archive-chat')
  const unarchiveHint = useShortcutHint('unarchive-chat')
  const pinHint = useShortcutHint('toggle-pinned')
  const hideHint = useShortcutHint('hide-window')
  // Kept on screen when you click away (Settings → Appearance) or pinned, nothing hides it by
  // itself, so it gets a close button (Liam). Esc and ⌘W still work.
  const staysUp = useStore(
    (s) => s.pinned || (s.expanded ? s.settings?.clickAwayExpanded : s.settings?.clickAwaySmall) !== 'hide',
  )

  // With the sidebar showing, the bar splits at its edge (Liam): ‹ › over the sidebar, the chat's
  // title and chips over the chat, so they read as the chat's and not the chat list's.
  const split = sidebarShows && showChatControls

  return (
    <header className="group/header drag-region flex h-11 shrink-0">
      {split && (
        <div className="flex w-64 shrink-0 items-center border-r bg-sidebar px-3">
          <HistoryArrows />
        </div>
      )}
      <div className="flex min-w-0 flex-1 items-center gap-1 border-b px-3">
        <div className="flex min-w-0 flex-1 items-center">
          {view !== 'chat' ? (
            <PageTitle title={PAGE_TITLES[view]} />
          ) : (
            <>
              {!split && <HistoryArrows />}
              <Title />
              {showChatControls && <FolderChip />}
              {showChatControls && <TemporaryChip />}
              <LocalOnlyChip />
              <ChatCost />
            </>
          )}
        </div>
        {showChatControls && !expanded && <RunningChats />}
        {showChatControls &&
          chat &&
          !chat.temporary &&
          (chat.archivedAt ? (
            <IconButton label={`Unarchive${unarchiveHint}`} onClick={() => runCommand('unarchive-chat')}>
              <ArchiveRestoreIcon className="size-4" />
            </IconButton>
          ) : (
            <IconButton
              label={`Archive: move out of the chat list${archiveHint}`}
              onClick={() => runCommand('archive-chat')}
            >
              <ArchiveIcon className="size-4" />
            </IconButton>
          ))}
        {/* The sidebar's New stands in for it while the sidebar shows (Liam's list): one, not two. */}
        {showChatControls && !sidebarShows && (
          <IconButton label={`New chat${newChatHint}`} onClick={() => runCommand('new-chat')}>
            <SquarePenIcon className="size-4" />
          </IconButton>
        )}
        <IconButton
          label={`${pinned ? 'Unpin: go away when you click away' : 'Pin: stay on top when you click away'}${pinHint}`}
          active={pinned}
          onClick={() => runCommand('toggle-pinned')}
        >
          <PinIcon className={cn('size-4', pinned && 'fill-current')} />
        </IconButton>
        <IconButton
          label={`${expanded ? 'Collapse' : 'Expand'}${expandHint}`}
          onClick={() => runCommand('toggle-expanded')}
        >
          {expanded ? <Minimize2Icon className="size-4" /> : <Maximize2Icon className="size-4" />}
        </IconButton>
        {staysUp && (
          <IconButton label={`Close${hideHint}`} onClick={() => runCommand('hide-window')}>
            <XIcon className="size-4" />
          </IconButton>
        )}
      </div>
    </header>
  )
}
