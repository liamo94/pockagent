import { useEffect, useRef, useState, type HTMLAttributes } from 'react'
import { useShallow } from 'zustand/react/shallow'
import {
  CircleCheckIcon,
  CircleIcon,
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
import { worktreeCountText } from '@shared/branch-list'
import { chatPlace } from '@shared/chat-filter'
import { isBusy, waitsInBackground } from '@shared/chat-status'
import { clickAwayNow, currentFolder, historySteps } from '@shared/command-context'
import { pinHelps } from '@shared/commands'
import { folderName, shortPath } from '@shared/folders'
import { projectOf } from '@shared/projects'
import { describeTotal, totalLabel, totalUsage } from '@shared/usage-display'
import { chatUsages } from '@shared/hand-offs'
import { Fit, FitLevel, useBarFit, useFit } from '@/lib/bar-fit'
import { hasAnyProvider, useCurrentChat, useCurrentMessages, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { GitChips } from './GitChips'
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
  const messages = useCurrentMessages()
  const temporary = useStore((s) => s.draftTemporary)
  const drag = useTitleDrag()
  const gone = useFit(Fit.noTitle)
  const rename = useInlineEdit(chat?.title ?? '', (title) => {
    if (chat) void api.chats.rename(chat.id, title)
  })

  // The window's heading for VoiceOver (12.32), not a button: Tab can't reach it, and a press does
  // nothing. ⌘K's Rename chat… renames it from the keyboard.
  // A new chat's name is for VoiceOver only: the page says "What can I help with?" and the
  // Temporary chip says which it is. Shown, it was the one thing that gave way, down to "N", with
  // the Folder and Temporary chips and "1 running" in the small window (Liam). Sending saves the
  // chat a moment before its first line names it, so it stays hidden till then, rather than
  // flashing "New chat".
  const unnamed = chat?.titleSource === 'pending' && chat.title === 'New chat'
  if (!chat || (unnamed && rename.draft === null))
    return (
      <span role="heading" aria-level={1} className="sr-only">
        {(chat ? chat.temporary : temporary) ? 'Temporary chat' : 'New chat'}
      </span>
    )
  // What the chat has cost so far, or its tokens on a plan, is in the title's tooltip. It was beside
  // the title while you hovered, but its room squeezed the folder chip, or moved it on hover (Liam).
  const total = totalUsage(chatUsages(messages))
  const tooltip = totalLabel(total) ? `Double-click to rename\n\n${describeTotal(total)}` : 'Double-click to rename'
  if (rename.draft !== null) {
    return <InlineEdit edit={rename} autoFocus className="min-w-20 flex-1 px-1.5 py-0.5 font-medium" />
  }
  // Too narrow for a few letters of it, beside the chips, and it goes (Liam: it was "half of the
  // letter A"). Rename chat… in ⌘K still renames it.
  if (gone)
    return (
      <span role="heading" aria-level={1} className="sr-only">
        {chat.title}
      </span>
    )
  return (
    <span
      role="heading"
      aria-level={1}
      data-fit-min={48}
      title={tooltip}
      // Out of the bar's drag area, which keeps the mouse for macOS: there it got no hover (so no
      // tooltip) and no double-click. Since it stopped being a button (12.32) only this says so.
      // useTitleDrag moves the window instead.
      // It gives way before any chip does (Liam): the folder's name is worth more than the title's end.
      className="min-w-0 shrink-[1000] truncate font-medium [app-region:no-drag]"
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
  const icon = useFit(Fit.icons)
  if (!on) return null
  return (
    <button
      type="button"
      title="Only models on this Mac or your network, and nothing sent over the internet. Click to turn it off"
      onClick={() => runCommand('toggle-local-only')}
      className="ml-2 flex shrink-0 items-center gap-1 rounded-full border border-brand/60 px-2 py-0.5 text-2xs text-brand [app-region:no-drag]"
    >
      <WifiOffIcon className="size-3" /> <span className={cn(icon && 'sr-only')}>Local only</span>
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
  // Short of room beside the folder and git chips, the word goes: the ghost stays, with its
  // tooltip, and VoiceOver still hears "Temporary".
  const cramped = useFit(Fit.icons)
  const about = 'Kept in memory only, never saved, and gone once you leave it'
  const chip =
    'ml-2 flex shrink-0 items-center gap-1 rounded-full border border-foreground/20 px-2 py-0.5 text-2xs [app-region:no-drag]'
  // Dashes, a faint fill and an accent ghost say temporary; the word stays grey like the other
  // chips (Liam: red text was "too in your face", and a red dashed chip looked like the
  // missing-folder warning). The fill tells on from off when the accent is grey too.
  const temporaryLook = 'border-dashed border-foreground/35 bg-foreground/5 text-muted-foreground'
  if (chat && !chat.temporary) return null
  if (chat)
    return (
      <>
        <span title={about} className={cn(chip, temporaryLook)}>
          <GhostIcon className="size-3 text-brand" /> <span className={cn(cramped && 'sr-only')}>Temporary</span>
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
        draftTemporary ? temporaryLook : 'text-muted-foreground',
        'hover:bg-muted hover:text-foreground active:bg-pressed',
      )}
    >
      <GhostIcon className={cn('size-3', draftTemporary && 'text-brand')} />{' '}
      <span className={cn(cramped && 'sr-only')}>Temporary</span>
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
  // Its icon in the folder's colour, as in the sidebar and ⌘K (Liam's list).
  const color = useStore((s) => chatPlace({ folder }, s.projects)?.color)
  const missing = useMissingFolder(folder)
  const trees = useWorktreeCount(folder)
  const short = useFit(Fit.shortFolder)
  if (!folder) {
    if (!isNew) return null
    return (
      <button
        type="button"
        aria-label="Link a project"
        // Every linked folder is a project (Liam, 26 December 2026), as in Claude Code and Codex.
        title={'Work in a project, a folder on your Mac:\nthe model knows its files, and @ finds them'}
        onClick={() => runCommand('link-folder')}
        className="ml-2 flex shrink-0 items-center gap-1 rounded-full border border-foreground/20 px-2 py-0.5 text-2xs text-muted-foreground [app-region:no-drag] hover:bg-muted active:bg-pressed hover:text-foreground"
      >
        <FolderIcon className="size-3 shrink-0" /> Project
      </button>
    )
  }
  const path = shortPath(folder, home)
  const Icon = project ? FolderOpenIcon : FolderIcon
  const where = project ? `Project ${project.name}, in ${path}` : `Project ${folderName(folder)}, in ${path}`
  return (
    <button
      type="button"
      aria-label={`${where}${missing ? ', missing' : ''}`}
      title={
        missing
          ? `${path} is missing: moved or deleted. Click to link another.`
          : `${where}.${trees ? `\n${trees}.` : ''}\nClick to change.`
      }
      onClick={() => runCommand('link-folder')}
      // It keeps its whole name and the chat's title gives way instead (Liam: "i dont like how the
      // folder on the top bar is cut off"). Only a name past max-w-32 ends in an ellipsis, or, the
      // last thing the bar gives up, any name too long for the room left.
      className={cn(
        'ml-2 flex items-center gap-1 rounded-full border border-foreground/20 px-2 py-0.5 text-2xs [app-region:no-drag]',
        short ? 'min-w-14 shrink' : 'shrink-0',
        missing
          ? 'border-dashed border-destructive/60 text-destructive'
          : 'text-muted-foreground hover:bg-muted active:bg-pressed hover:text-foreground',
      )}
    >
      <Icon className="size-3 shrink-0" style={missing ? undefined : { color: `var(--tag-${color})` }} />
      <span className="min-w-0 max-w-32 truncate">{project?.name ?? folderName(folder)}</span>
    </button>
  )
}

/** How often the folder chip asks again how many worktrees there are, at most. */
const TREES_GAP_MS = 60_000

/**
 * "4 worktrees, 2 merged" for the folder chip's tooltip (15.4b): the repo's worktrees besides its
 * own checkout, asked when the folder changes and when the window shows, at most once a minute.
 * Null with none, outside git, or until main has said.
 */
function useWorktreeCount(folder: string | null): string | null {
  const [count, setCount] = useState<{ folder: string; text: string | null } | null>(null)
  useEffect(() => {
    if (!folder) return
    let current = true
    let askedAt = 0
    const ask = (): void => {
      if (Date.now() - askedAt < TREES_GAP_MS) return
      askedAt = Date.now()
      void api.folders.worktreeCount(folder).then(
        (n) => current && setCount({ folder, text: n?.worktrees ? worktreeCountText(n) : null }),
        () => {},
      )
    }
    ask()
    const stop = api.onEvent((event) => {
      if (event.type === 'window-shown') ask()
    })
    return () => {
      current = false
      stop()
    }
  }, [folder])
  return count?.folder === folder ? count.text : null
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

/** The small window has no chat list, so replies running in other chats show here, one click away. */
function RunningChats() {
  const chats = useStore((s) => s.chats)
  const statuses = useStore((s) => s.statuses)
  const currentChatId = useStore((s) => s.currentChatId)
  const openChat = useStore((s) => s.openChat)
  // One waiting on commands it left running in the background waits, as a merge does: not here.
  const running = chats.filter(
    (c) => c.id !== currentChatId && isBusy(statuses[c.id]) && !waitsInBackground(statuses[c.id]),
  )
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
  const clickAway = useStore(clickAwayNow)
  const staysUp = pinned || clickAway !== 'hide'
  const bar = useRef<HTMLDivElement>(null)
  const fit = useBarFit(bar)

  return (
    <header className="drag-region flex h-11 shrink-0 items-center gap-1 border-b px-3">
      {/* Clipped as a last resort, for a bar too narrow even with every step useBarFit takes: past
          that, its chips ran under the buttons. The margin keeps focus rings. A chip past the edge
          then goes altogether (data-clipped), so Tab can't land on it out of sight. */}
      <div
        ref={bar}
        className="flex min-w-0 flex-1 items-center overflow-clip [overflow-clip-margin:4px] [&>[data-clipped]]:invisible"
      >
        <FitLevel value={fit}>
          {view !== 'chat' ? (
            <PageTitle title={PAGE_TITLES[view]} />
          ) : (
            <>
              <HistoryArrows />
              <Title />
              {showChatControls && <FolderChip />}
              {showChatControls && <GitChips />}
              {showChatControls && <TemporaryChip />}
              <LocalOnlyChip />
            </>
          )}
        </FitLevel>
      </div>
      {showChatControls && !expanded && <RunningChats />}
      {showChatControls &&
        chat &&
        !chat.temporary &&
        (chat.archivedAt ? (
          <IconButton label={`Mark not done${unarchiveHint}`} onClick={() => runCommand('unarchive-chat')}>
            <CircleIcon className="size-4" />
          </IconButton>
        ) : (
          <IconButton
            label={`Mark done: move it under Done in the chat list${archiveHint}`}
            onClick={() => runCommand('archive-chat')}
          >
            <CircleCheckIcon className="size-4" />
          </IconButton>
        ))}
      {/* The sidebar's New stands in for it while the sidebar shows (Liam's list): one, not two. */}
      {showChatControls && !sidebarShows && (
        <IconButton label={`New chat${newChatHint}`} onClick={() => runCommand('new-chat')}>
          <SquarePenIcon className="size-4" />
        </IconButton>
      )}
      {pinHelps({ pinned, clickAway }) && (
        <IconButton
          label={`${pinned ? 'Unpin: go away when you click away' : 'Pin: stay on top when you click away'}${pinHint}`}
          active={pinned}
          onClick={() => runCommand('toggle-pinned')}
        >
          <PinIcon className={cn('size-4', pinned && 'fill-current')} />
        </IconButton>
      )}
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
    </header>
  )
}
