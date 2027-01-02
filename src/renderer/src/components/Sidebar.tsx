import {
  createContext,
  memo,
  useCallback,
  useEffect,
  useContext,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
  useSyncExternalStore,
} from 'react'
import { flushSync } from 'react-dom'
import {
  AlarmClockIcon,
  AlarmClockOffIcon,
  CircleCheckIcon,
  CircleXIcon,
  CircleIcon,
  CircleStopIcon,
  CornerLeftUpIcon,
  ArrowUpRightIcon,
  FolderIcon,
  HashIcon,
  LinkIcon,
  PencilIcon,
  CodeXmlIcon,
  ChevronDownIcon,
  DownloadIcon,
  BookmarkIcon,
  GitMergeIcon,
  BookmarkXIcon,
  TagIcon,
  Trash2Icon,
  ChevronRightIcon,
  MessageSquareIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SearchIcon,
  SearchXIcon,
  SettingsIcon,
  TimerIcon,
  XIcon,
} from 'lucide-react'
import { defaultRangeExtractor, useVirtualizer, type VirtualItem } from '@tanstack/react-virtual'
import { useShallow } from 'zustand/react/shallow'
import {
  chatPlace,
  filterChoices,
  filterKey,
  filterName,
  inFilter,
  placeMatches,
  type ChatFilter,
  type Place,
} from '@shared/chat-filter'
import { isBusy, statusLabel } from '@shared/chat-status'
import { chatLink } from '@shared/deep-link'
import { modelNameWithProvider, sameModel } from '@shared/model-ref'
import { highlightedRow, inOrder, NO_SELECTION, selectRun, stepRow, toggleChat } from '@shared/chat-selection'
import { sidebarOrder } from '@shared/recent-chats'
import { DEFAULT_SNOOZE_TIMES, snoozeChoices, snoozeLabel, snoozeShort } from '@shared/snooze'
import { parseSearch, passesHere, searchIn } from '@shared/search-filters'
import { toAccelerator } from '@shared/shortcuts'
import { sameTag } from '@shared/tags'
import type { Chat } from '@shared/types'
import { checksNoticeText } from '@shared/git'
import { mergeActive, type MergeRequest } from '@shared/merges'
import { watchedPr } from '@shared/worktrees'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useInlineEdit } from '@/hooks/useInlineEdit'
import { useSearch } from '@/hooks/useSearch'
import { api } from '@/lib/api'
import { stopChatWait, useChatWait } from '@/lib/chat-wait'
import { exportChats } from '@/lib/data'
import { copyText, runCommand, useShortcutHint } from '@/lib/commands'
import { formatShortcut, groupByDate, shortAgo, timeAgo } from '@/lib/format'
import { fadeIn, reducedMotion } from '@/lib/motion'
import {
  anchorAt,
  cameRows,
  entryHeight,
  entryIndex,
  heldEntry,
  sidebarEntries,
  type Anchor,
  type Entry,
} from '@/lib/sidebar-entries'
import { useStore, type StoreState } from '@/lib/store'
import { cn } from '@/lib/utils'
import { EmptyState, quoted } from './EmptyState'
import { FilterIcon } from './FilterIcon'
import { Highlight } from './Highlight'
import { FilterChips, FilterMenu } from './SearchFilters'
import { InlineEdit } from './InlineEdit'
import { ProviderLogo, providerLogo } from './ProviderLogo'
import { ChatActivity } from './ChatActivity'
import { WaitDot, WaitLine } from './ChatWait'
import { StatusDot } from './StatusDot'
import { TagPill } from './TagPill'
import { RunningTime } from './RunningTime'
import { unlisted } from '@shared/hand-offs'

/** The time, a minute at a time, for the rows' "5m" and "2d": one timer however many rows there are. */
let minute = Date.now()
const minuteListeners = new Set<() => void>()
let minuteTimer: ReturnType<typeof setInterval> | undefined
function useMinute(): number {
  return useSyncExternalStore(
    (onChange) => {
      minuteListeners.add(onChange)
      minuteTimer ??= setInterval(() => {
        minute = Date.now()
        for (const listener of minuteListeners) listener()
      }, 60_000)
      return () => {
        minuteListeners.delete(onChange)
        if (minuteListeners.size > 0) return
        clearInterval(minuteTimer)
        minuteTimer = undefined
      }
    },
    () => minute,
  )
}

/** The row ↑ and ↓ have reached in the small window's chat list (ChatListDialog), if any. */
const HighlightedRow = createContext<string | null>(null)

/** What a chat's menu is built from: ⋯ opens it as a dropdown, right-click as a context menu. */
type MenuParts = {
  Item: ComponentType<{ onSelect?: (e: Event) => void; variant?: 'default' | 'destructive'; children: ReactNode }>
  Separator: ComponentType
  Shortcut: ComponentType<{ children: ReactNode }>
  Sub: ComponentType<{ children: ReactNode }>
  SubTrigger: ComponentType<{ children: ReactNode }>
  SubContent: ComponentType<{ className?: string; children: ReactNode }>
}
const DROPDOWN: MenuParts = {
  Item: DropdownMenuItem,
  Separator: DropdownMenuSeparator,
  Shortcut: DropdownMenuShortcut,
  Sub: DropdownMenuSub,
  SubTrigger: DropdownMenuSubTrigger,
  SubContent: DropdownMenuSubContent,
}
const CONTEXT: MenuParts = {
  Item: ContextMenuItem,
  Separator: ContextMenuSeparator,
  Shortcut: ContextMenuShortcut,
  Sub: ContextMenuSub,
  SubTrigger: ContextMenuSubTrigger,
  SubContent: ContextMenuSubContent,
}

/**
 * Snooze ▸ in a row's menu: your snooze times, each saying when, then Pick a time…, which opens
 * ⌘K's Snooze for this chat to type one. The times are worked out as the menu opens.
 */
function SnoozeMenu({ chat, parts }: { chat: Chat; parts: MenuParts }) {
  const { Sub, SubTrigger, SubContent } = parts
  return (
    <Sub>
      <SubTrigger>
        <AlarmClockIcon />
        {chat.snoozedUntil ? 'Snooze again' : 'Snooze'}
      </SubTrigger>
      <SubContent className="min-w-52">
        <SnoozeItems chat={chat} parts={parts} />
      </SubContent>
    </Sub>
  )
}

/** Snooze ▸'s items, made each time it opens, so each time is worked out from then. */
function SnoozeItems({ chat, parts: { Item, Separator } }: { chat: Chat; parts: MenuParts }) {
  const times = useStore((s) => s.settings?.snoozeTimes ?? DEFAULT_SNOOZE_TIMES)
  const [now] = useState(Date.now)
  const { snoozeChats, snoozeWith } = useStore.getState()
  return (
    <>
      {snoozeChoices(times, now).map((c) => (
        <Item key={c.name + c.when} onSelect={() => snoozeChats([chat], c.at)}>
          <span className="min-w-0 flex-1 truncate">{c.name}</span>
          <span className="ml-4 text-xs text-muted-foreground">{snoozeLabel(c.at, now)}</span>
        </Item>
      ))}
      <Separator />
      <Item onSelect={() => snoozeWith([chat])}>Pick a time…</Item>
    </>
  )
}

/**
 * One chat in the list. Search results pass the matching text (if it wasn't the title) as
 * `snippet`. `place` is its project's or folder's name (8.7), null for a chat in neither, and
 * left off (undefined) while the list shows one project or folder. Its tags follow (11.2), apart
 * from the one the list is filtered to.
 * A bookmarked chat has a bookmark before its time: bookmarked chats stay in the list where they
 * fall, and ⌘B lists them in your order (they took the Pinned section's place, Liam).
 * `pick` takes a ⌘-click or ⇧-click (11.8), saying whether it did, so the click doesn't open it.
 * Two lines (Liam's list): its title and how long ago it was last used ("2d"), then its project
 * (or "No project") on the left, so every row's second line starts the same way, then the started
 * from and changed files icons, its model and tags in their colours. Compact keeps one line, its
 * first tag and folder in the time's place.
 */
/**
 * "Started from “…”" over a row's title, for a chat another started (start_chat): the app's own
 * tooltip, as Mark done's is, after the same 800 ms. Without `text`, just the title.
 */
function StartedFromTip({ text, children }: { text: string | undefined; children: ReactElement }) {
  if (!text) return children
  return (
    <Tooltip delayDuration={800}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  )
}

const ChatRow = memo(function ChatRow({ chat, searching = false, snippet = null, place, pick }: RowProps) {
  // What's this row's own, in one subscription; what every row shares comes from the list (RowShared).
  const { status, picking, picked, isOpen, startedFromTitle, mergeFailed } = useStore(
    useShallow((s) => ({
      status: s.statuses[chat.id],
      // While chats are picked (11.8), they're what's marked, not the one on screen.
      picking: s.chatSelection.ids.length > 0,
      picked: s.chatSelection.ids.includes(chat.id),
      isOpen: s.currentChatId === chat.id,
      // The title of the chat that started it (start_chat), null once that's gone; none for most.
      startedFromTitle: chat.startedFrom ? (s.chats.find((c) => c.id === chat.startedFrom)?.title ?? null) : undefined,
      // A merge waiting for its checks with one failed (group B review): marked while it is.
      mergeFailed: s.merges.find((r) => r.chatId === chat.id && mergeActive(r) && !!r.failed?.length),
    })),
  )
  const current = isOpen && !picking
  const highlighted = useContext(HighlightedRow) === chat.id
  const { filter, deleteKeys, compact, models, usual, providers, accounts } = useContext(RowShared)
  const { openChat, archive, unarchive, bookmarkChat, unbookmarkChat, deleteChat, snoozeChats } = useStore.getState()
  const tags = chat.tags.filter((t) => filter?.kind !== 'tag' || !sameTag(t, filter.name))
  const rename = useInlineEdit(chat.title, (title) => void api.chats.rename(chat.id, title))
  const renameInput = useRef<HTMLInputElement>(null)
  const now = useMinute()
  const busy = isBusy(status)
  // Waiting on a merge (Liam: "different from 'running'"): its own mark when there's no status to
  // show, and its own second line, unread or not, until it ends.
  const wait = useChatWait(chat.id)
  // The model is said only where it isn't your default (Liam's list): the same name on every row
  // told rows apart by nothing.
  const showsModel = !usual || !sameModel(chat.model, usual)
  // With the provider when two you have share the name: Opus 5.5 on Claude Code and on your key
  // look the same otherwise, and only one of them is your default.
  const modelLabel = modelNameWithProvider(models, chat.model, providers, accounts ?? {})
  const logo = providerLogo(providers, chat.model.providerId)
  const renaming = rename.draft !== null
  // The time always ends the row, in one column; in one line (Compact) a tag and a folder come before it.
  const showsTime = !busy && !renaming
  // ⋯'s menu or right-click's is open: Mark done's tooltip gives way to it, and doesn't come back as it closes.
  const [menuOpen, setMenuOpen] = useState(false)
  // ⋯'s menu alone, which keeps Mark done and ⋯ showing while it's open.
  const [optionsOpen, setOptionsOpen] = useState(false)
  // Right-click's, which tints the row as if pointed at.
  const [contextOpen, setContextOpen] = useState(false)
  // Each made the first time it's asked for.
  const [optionsMade, optionsTrigger, askOptions] = useLazyMenu<HTMLSpanElement>()
  const [contextMade, contextTrigger, askContext] = useLazyMenu<HTMLSpanElement>()
  const [tipOpen, setTipOpen] = useState(false)
  const row = useRef<HTMLDivElement>(null)
  const rowId = `chat-row-${chat.id}`
  // The open chat is kept in view, so one opened from ⌘K or ⌃Tab isn't under the Settings bar.
  useEffect(() => {
    if (current) row.current?.scrollIntoView({ block: 'nearest' })
  }, [current])
  // And so is the row ↑ and ↓ move to.
  useEffect(() => {
    if (highlighted) row.current?.scrollIntoView({ block: 'nearest' })
  }, [highlighted])
  // While you point at the row, its end makes way for Mark done and ⋯ (12.19), and while ⋯'s menu is open.
  // That's the row's own `data-options-open`, not `:has([data-state=open])`: Chromium checked a
  // `:has()` on every row again whenever anything in the window opened or closed (a tooltip, ⌘K),
  // and restyled them all (DECISIONS: A change in one corner restyles only that corner).
  const makesWay = 'group-focus-within:hidden group-hover:hidden group-data-options-open:hidden'
  // The chat that started it (start_chat), named when you point at the title; or that it's gone
  // (deleted, or never on this Mac: a chat imported without it).
  const startedFrom =
    startedFromTitle === undefined
      ? undefined
      : startedFromTitle === null
        ? 'Started from a chat that’s gone'
        : `Started from “${startedFromTitle}”`
  // Started by another chat (start_chat): the arrow the chat's own "Started from" line has, as a
  // timer didn't say it (Liam), naming that chat when you point at it or at the title. Another
  // background task (9.14), one you started or a scheduled prompt's, keeps the timer.
  const iconClass = 'size-3 shrink-0 text-muted-foreground'
  const task = startedFrom ? (
    <StartedFromTip text={startedFrom}>
      <CornerLeftUpIcon aria-label={startedFrom} className={iconClass} />
    </StartedFromTip>
  ) : (
    chat.task && (
      <StartedFromTip text="Background task">
        <TimerIcon aria-label="Background task" className={iconClass} />
      </StartedFromTip>
    )
  )
  // Claude Code or Codex changed files in it (12.19). It follows the project (Liam).
  const changed = chat.changedFiles && (
    <CodeXmlIcon aria-label="Changed files" className="size-3 shrink-0 text-muted-foreground" />
  )
  const folder = (className: string) =>
    place && (
      <span className={cn('flex min-w-0 items-center gap-1', className)}>
        <FolderIcon aria-hidden className="size-3 shrink-0" style={{ color: `var(--tag-${place.color})` }} />
        <span className="truncate">{place.name}</span>
      </span>
    )

  // The one-click button in the time's place: Unsnooze in Snoozed, else Mark done or not done.
  const quickLabel = chat.snoozedUntil !== null ? 'Unsnooze' : chat.archivedAt ? 'Mark not done' : 'Mark done'
  // ⋯'s menu and right-click's (Liam's list) are the same items.
  const items = (parts: MenuParts): ReactNode => {
    const { Item, Separator, Shortcut } = parts
    return (
      <>
        <Item onSelect={rename.start}>
          <PencilIcon />
          Rename
        </Item>
        {!chat.temporary && (
          <Item onSelect={() => void openChat(chat.id).then(() => useStore.getState().openPalette('tags'))}>
            <TagIcon />
            Tags…
          </Item>
        )}
        {!chat.temporary && (
          <Item
            onSelect={() => {
              void openChat(chat.id).then(() => useStore.getState().openPalette('continue'))
            }}
          >
            <ArrowUpRightIcon />
            Continue on…
          </Item>
        )}
        {chat.pinned !== null ? (
          <Item onSelect={() => unbookmarkChat(chat)}>
            <BookmarkXIcon />
            Remove bookmark
          </Item>
        ) : (
          !chat.archivedAt &&
          !chat.temporary && (
            <Item onSelect={() => bookmarkChat(chat)}>
              <BookmarkIcon />
              Bookmark
            </Item>
          )
        )}
        {wait && (
          <Item onSelect={() => stopChatWait(chat.id)}>
            <CircleStopIcon />
            Stop waiting
          </Item>
        )}
        {!chat.temporary && <SnoozeMenu chat={chat} parts={parts} />}
        {chat.snoozedUntil !== null && (
          <Item onSelect={() => snoozeChats([chat], null)}>
            <AlarmClockOffIcon />
            Unsnooze
          </Item>
        )}
        {chat.archivedAt ? (
          <Item onSelect={() => unarchive(chat)}>
            <CircleIcon />
            Mark not done
          </Item>
        ) : (
          <Item onSelect={() => archive(chat)}>
            <CircleCheckIcon />
            Mark done
          </Item>
        )}
        {/* For another chat (paste the link into its composer and it's linked in), other apps,
          or `pockagent open|ask --chat ID`. A temporary chat isn't saved, so can't be opened. */}
        {!chat.temporary && (
          <>
            <Separator />
            <Item onSelect={() => copyText(chatLink(chat.id), 'Link copied. Paste it into a chat to link this one.')}>
              <LinkIcon />
              Copy link
            </Item>
            <Item onSelect={() => copyText(chat.id, 'Chat ID copied.')}>
              <HashIcon />
              Copy ID
            </Item>
          </>
        )}
        <Separator />
        <Item variant="destructive" onSelect={() => deleteChat(chat)}>
          <Trash2Icon />
          Delete
          {/* Delete has no keys of its own unless you give it some (Settings → Shortcuts). */}
          {deleteKeys && <Shortcut>{formatShortcut(deleteKeys)}</Shortcut>}
        </Item>
      </>
    )
  }
  // The menu gives focus back to ⋯ or the row as it closes, which would leave the rename box unfocused.
  const keepRenameFocus = (e: Event): void => {
    if (rename.draft === null) return
    e.preventDefault()
    renameInput.current?.select()
  }
  const menuOpened = (open: boolean): void => {
    setMenuOpen(open)
    setTipOpen(false)
  }

  // ⋯, which opens its menu. It hands each press to the menu's own trigger, an empty box laid over
  // it that's made with the menu, so the button itself is never swapped mid-press.
  const optionsButton = useRef<HTMLButtonElement>(null)
  const optionsId = `${rowId}-options`

  return (
    <>
      <div
        ref={row}
        title={busy ? statusLabel(status) : undefined}
        // Right-click (or ⌃-click) opens the same menu as ⋯, where you point (Liam's list); while
        // renaming, the text's own.
        onContextMenu={(e) => {
          if (renaming) return
          e.preventDefault()
          askContext(new MouseEvent('contextmenu', pointerInit(e)))
        }}
        // ⇧-click would select the rows' text on its way.
        onMouseDown={(e) => (e.shiftKey || e.metaKey) && e.preventDefault()}
        onClick={(e) => pick(chat, e) || void openChat(chat.id)}
        data-picked={picked || undefined}
        data-options-open={optionsOpen || undefined}
        data-context-open={contextOpen || undefined}
        className={cn(
          // A tint of the text colour, not --muted: the sidebar is itself a tint of the page, and
          // --muted on it was 242 against 241 in light (the blind review).
          'group flex cursor-pointer flex-col gap-0.5 rounded-lg px-2 py-1.5 hover:bg-foreground/4 active:bg-foreground/8 compact:rounded-md compact:py-0.5',
          // The row shows the focus of the title's button, which opens it from the keyboard (12.32).
          'has-[[data-open-chat]:focus-visible]:outline-2 has-[[data-open-chat]:focus-visible]:outline-ring',
          // The open chat: grey like any selection, its title in medium. Its red bar (12.27) went with
          // two-line rows, where it read as a stray edge (Liam).
          // Three times a hovered row's tint, so the open chat isn't mistaken for the one you point at.
          // While its right-click menu is open, as if pointed at; a marked row keeps its own tint.
          !current && !picked && !highlighted && 'data-context-open:bg-foreground/4',
          current && 'bg-foreground/12 hover:bg-foreground/12',
          picked && 'bg-foreground/12 hover:bg-foreground/14',
          // ↑ and ↓'s row, as ⌘K marks its own.
          highlighted && 'bg-accent text-accent-foreground hover:bg-accent',
        )}
      >
        {/* Spaced by margins, not a gap, so Mark done and ⋯ take no room at all until they show. */}
        <div className="flex min-h-5 items-center compact:min-h-0">
          {renaming ? (
            <InlineEdit
              edit={rename}
              ref={renameInput}
              onClick={(e) => e.stopPropagation()}
              className="min-w-0 flex-1 px-1 text-xs"
            />
          ) : (
            <StartedFromTip text={startedFrom}>
              {/* A button, so Tab and VoiceOver reach the chat and Return or Space opens it (12.32): a click
                on it is the row's. */}
              <button
                type="button"
                data-open-chat
                aria-current={current ? 'page' : undefined}
                // VoiceOver reads the rest of the row with its title: how long ago, then changed files, the model,
                // tags and folder, which sit outside the button.
                aria-describedby={`${rowId}-time ${rowId}-more`}
                className={cn(
                  'flex min-w-0 flex-1 cursor-pointer items-center gap-1 text-left text-xs text-foreground/90 outline-none',
                  // Only the open chat's title is bold (Liam's list), so it stands out from the rest.
                  current && 'font-medium text-foreground',
                )}
              >
                {/* Without a second line (Compact, or a search's match), these go beside the title. */}
                {(compact || snippet) && task}
                {(compact || snippet) && changed}
                <span className="truncate">{chat.title}</span>
                {picked && <span className="sr-only">(selected)</span>}
              </button>
            </StartedFromTip>
          )}
          {/* In one line, its folder and first tag sit at its end (Compact). */}
          {compact && !renaming && place && (
            <span className={cn('ml-2 flex max-w-20 shrink-0 text-2xs text-muted-foreground', makesWay)}>
              {folder('')}
            </span>
          )}
          {compact && !renaming && tags.length > 0 && (
            <span
              title={tags.map((t) => `#${t}`).join(' ')}
              className={cn('ml-2 flex shrink-0 items-center gap-1 text-2xs text-muted-foreground', makesWay)}
            >
              <TagPill tag={tags[0]!} className="max-w-24" />
              {tags.length > 1 && (
                <span>
                  <span className="sr-only">and </span>+{tags.length - 1}
                  <span className="sr-only"> more</span>
                </span>
              )}
            </span>
          )}
          {/* A search's result says it's done before the time, which keeps its column; any row says
            it's bookmarked. A done chat keeps its bookmark without showing it, as ⌘B doesn't list it. */}
          {searching && chat.archivedAt && (
            <CircleCheckIcon aria-label="Done" className={cn('ml-2 size-3 shrink-0 text-muted-foreground', makesWay)} />
          )}
          {/* Its pull request's checks passed or failed (15.5), until the chat is opened. */}
          {!chat.archivedAt && checksMark(chat, makesWay, mergeFailed)}
          {/* Its branch's pull request merged (15.3b): the chat asks whether it's done. */}
          {!chat.archivedAt && mergedPr(chat) && (
            <GitMergeIcon
              aria-label={`#${mergedPr(chat)} merged`}
              className={cn('ml-2 size-3 shrink-0 text-violet-600 dark:text-violet-400', makesWay)}
            />
          )}
          {!chat.archivedAt && chat.pinned !== null && (
            <BookmarkIcon
              aria-label="Bookmarked"
              className={cn('ml-2 size-3 shrink-0 fill-current text-muted-foreground', makesWay)}
            />
          )}
          {status ? (
            <span className={cn('ml-2 flex shrink-0', makesWay)}>
              <StatusDot status={status} />
            </span>
          ) : (
            wait && (
              <span className={cn('ml-2 flex shrink-0', makesWay)}>
                <WaitDot wait={wait} />
              </span>
            )
          )}
          {/* How long its reply has run (12.19), beside the spinner. */}
          {busy && status.since !== undefined && (
            <RunningTime since={status.since} className={cn('ml-1.5', makesWay)} />
          )}
          {/* A snoozed chat says when it comes back, not how long ago it was used. */}
          {showsTime &&
            (chat.snoozedUntil !== null ? (
              <span
                id={`${rowId}-time`}
                title={`Snoozed until ${snoozeLabel(chat.snoozedUntil, now)}`}
                className={cn(
                  'ml-2 flex shrink-0 items-center gap-1 text-2xs text-muted-foreground tabular-nums',
                  makesWay,
                )}
              >
                <AlarmClockIcon aria-hidden className="size-3" />
                <span aria-hidden>{snoozeShort(chat.snoozedUntil, now)}</span>
                <span className="sr-only">Snoozed until {snoozeLabel(chat.snoozedUntil, now)}</span>
              </span>
            ) : (
              <span
                id={`${rowId}-time`}
                className={cn('ml-2 shrink-0 text-2xs text-muted-foreground tabular-nums', makesWay)}
              >
                <span aria-hidden>{shortAgo(chat.lastActiveAt, now)}</span>
                <span className="sr-only">{timeAgo(chat.lastActiveAt, now)}</span>
              </span>
            ))}
          {/* Mark done in one click (12.19), Mark not done on a done row, and ⋯: there while you point
            at the row or reach it with Tab, in the time's place. No width otherwise, but still there
            for VoiceOver and Tab. */}
          <span
            className={cn(
              'flex w-0 shrink-0 items-center gap-0.5 overflow-hidden',
              // Shown, it lets their focus rings out.
              'group-focus-within:ml-2 group-focus-within:w-auto group-focus-within:overflow-visible',
              'group-hover:ml-2 group-hover:w-auto group-hover:overflow-visible',
              'group-data-options-open:ml-2 group-data-options-open:w-auto group-data-options-open:overflow-visible',
            )}
          >
            {!chat.temporary && !renaming && (
              // The app's own tooltip (Liam's list): a `title` was slow and often didn't show at all.
              // It waits a little longer than others (800 ms, not 500), so passing over rows doesn't flash it.
              // Above, as the app's other tooltips are (Liam: not on the left).
              <Tooltip delayDuration={800} open={tipOpen && !menuOpen} onOpenChange={setTipOpen}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label={`${quickLabel}: “${chat.title}”`}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (chat.snoozedUntil !== null) snoozeChats([chat], null)
                      else if (chat.archivedAt) unarchive(chat)
                      else archive(chat)
                    }}
                    className={ROW_BUTTON}
                  >
                    {chat.snoozedUntil !== null ? (
                      <AlarmClockOffIcon className="size-3.5" />
                    ) : chat.archivedAt ? (
                      <CircleIcon className="size-3.5" />
                    ) : (
                      <CircleCheckIcon className="size-3.5" />
                    )}
                  </button>
                </TooltipTrigger>
                <TooltipContent>{quickLabel}</TooltipContent>
              </Tooltip>
            )}
            <span className="relative flex">
              <button
                ref={optionsButton}
                id={optionsId}
                type="button"
                aria-label={`Options for “${chat.title}”`}
                aria-haspopup="menu"
                aria-expanded={optionsOpen}
                title="Chat options"
                onClick={(e) => e.stopPropagation()}
                // What opens a Radix dropdown: a left press, or Return, Space or ↓.
                onPointerDown={(e) => {
                  if (e.button !== 0 || e.ctrlKey) return
                  e.preventDefault()
                  e.stopPropagation()
                  askOptions(new PointerEvent('pointerdown', { ...pointerInit(e), button: 0, buttons: 1 }))
                }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'ArrowDown') return
                  e.preventDefault()
                  e.stopPropagation()
                  askOptions(
                    new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: e.key, code: e.code }),
                  )
                }}
                className={ROW_BUTTON}
              >
                <MoreHorizontalIcon className="size-3.5" />
              </button>
              {optionsMade && (
                <DropdownMenu
                  onOpenChange={(open) => {
                    menuOpened(open)
                    setOptionsOpen(open)
                  }}
                >
                  {/* Where the menu opens from: the button's whole 24 px, past the -my-1 that keeps
                      the line its height. Hidden from the accessibility tree, as the button is ⋯;
                      the focus Radix gives it back as the menu closes goes on to the button. */}
                  <DropdownMenuTrigger asChild>
                    <span
                      ref={optionsTrigger}
                      aria-hidden
                      tabIndex={-1}
                      onFocus={() => optionsButton.current?.focus()}
                      className="pointer-events-none absolute inset-x-0 -inset-y-1"
                    />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    aria-labelledby={optionsId}
                    onClick={(e) => e.stopPropagation()}
                    onCloseAutoFocus={keepRenameFocus}
                  >
                    {items(DROPDOWN)}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </span>
          </span>
        </div>
        {/* The second line (Liam's list): what it matched in a search, what a running reply is doing, or
          its project, started from and changed files, its model and tags. Compact leaves it off but
          for a search's match. */}
        {snippet ? (
          <div className="truncate text-2xs text-muted-foreground">
            <Highlight snippet={snippet} />
          </div>
        ) : busy ? (
          !compact && <ChatActivity id={`${rowId}-more`} status={status} />
        ) : wait ? (
          !compact && <WaitLine id={`${rowId}-more`} wait={wait} />
        ) : (
          !compact &&
          (place !== undefined || task || changed || showsModel || tags.length > 0) && (
            <div
              id={`${rowId}-more`}
              className="flex min-w-0 items-center gap-2 overflow-hidden text-2xs text-muted-foreground"
            >
              {/* The project always leads (Liam), up to half the line so the rest still shows; a chat in
                none says so, dimmer, so it doesn't read as a project of that name. */}
              {place
                ? folder('max-w-[50%] shrink-0')
                : place === null && (
                    <span className="flex shrink-0 items-center gap-1 text-muted-foreground/60">
                      <FolderIcon aria-hidden className="size-3 shrink-0" />
                      No project
                    </span>
                  )}
              {task}
              {changed}
              {showsModel && (
                <span className="flex min-w-0 items-center gap-1">
                  <ProviderLogo logo={logo} className="size-3 shrink-0" />
                  <span className="truncate">{modelLabel}</span>
                </span>
              )}
              {tags.map((tag) => (
                <TagPill key={tag} tag={tag} className="max-w-28 min-w-0" />
              ))}
            </div>
          )
        )}
      </div>
      {contextMade && (
        <ContextMenu
          onOpenChange={(open) => {
            menuOpened(open)
            setContextOpen(open)
            // Its items act on this chat alone, so picked chats let go, rather than look included.
            if (open && picking) useStore.getState().setChatSelection(NO_SELECTION)
          }}
        >
          {/* It opens where the row was right-clicked, from the event the row hands it, which goes
              no further. */}
          <ContextMenuTrigger asChild>
            <span ref={contextTrigger} hidden onContextMenu={(e) => e.stopPropagation()} />
          </ContextMenuTrigger>
          <ContextMenuContent
            className="min-w-40"
            onClick={(e) => e.stopPropagation()}
            onCloseAutoFocus={keepRenameFocus}
          >
            {items(CONTEXT)}
          </ContextMenuContent>
        </ContextMenu>
      )}
    </>
  )
}, sameRow)

interface RowProps {
  chat: Chat
  searching?: boolean
  snippet?: string | null
  place?: Place | null
  pick: (chat: Chat, e: MouseEvent) => boolean
}

/**
 * How `sameRow` compares each of a row's props: a row draws again only when what it shows changed
 * (10x hunt). Its chat is kept while it's the same (`keepUnchanged`); a place by what it shows.
 * Every prop has to be here, or this doesn't compile.
 */
const SAME_PROP: { [K in keyof Required<RowProps>]: (a: RowProps[K], b: RowProps[K]) => boolean } = {
  chat: Object.is,
  searching: Object.is,
  snippet: Object.is,
  // Null (no project) and undefined (not shown) draw differently.
  place: (a, b) => a === b || (!!a && !!b && a.name === b.name && a.color === b.color),
  pick: Object.is,
}
const ROW_PROPS = Object.keys(SAME_PROP) as (keyof RowProps)[]

function sameRow(a: RowProps, b: RowProps): boolean {
  const same = <K extends keyof RowProps>(key: K): boolean =>
    (SAME_PROP[key] as (x: RowProps[K], y: RowProps[K]) => boolean)(a[key], b[key])
  return ROW_PROPS.every(same)
}

/** What every row reads, read once by the list and handed down (ROADMAP: fewer store subscriptions in each row). */
interface RowSharing {
  filter: ChatFilter | null
  deleteKeys: string | undefined
  compact: boolean
  models: StoreState['models']
  usual: StoreState['defaultModel']
  providers: StoreState['providers']
  accounts: NonNullable<StoreState['settings']>['accounts'] | undefined
}
const RowShared = createContext<RowSharing>({
  filter: null,
  deleteKeys: undefined,
  compact: false,
  models: [],
  usual: null,
  providers: [],
  accounts: undefined,
})

/** A mouse event's place, for one made to stand in for it. */
const pointerInit = (e: MouseEvent | ReactPointerEvent): PointerEventInit => ({
  bubbles: true,
  cancelable: true,
  clientX: e.clientX,
  clientY: e.clientY,
  screenX: e.screenX,
  screenY: e.screenY,
  pointerType: 'pointerType' in e ? e.pointerType : 'mouse',
})

/**
 * A row's menu, made the first time it's asked for (the 10x hunt, 25 December 2026). A Radix menu
 * listens to every key typed on the page from when it's made, open or not, and adds two listeners
 * more each time: with a ⋯ menu and a right-click menu on each of 3,000 rows, a key typed anywhere
 * went through 6,000 of them. `ask` makes the menu and hands its trigger the event that asked once
 * it's there, so the first press opens it as it always did (from the keyboard, on its first item);
 * after that, events go straight to the trigger.
 */
function useLazyMenu<T extends HTMLElement>() {
  const [mounted, setMounted] = useState(false)
  const trigger = useRef<T>(null)
  const waiting = useRef<Event | null>(null)
  // After the menu's own effects, so it's listening for keys when the event comes.
  useEffect(() => {
    const event = waiting.current
    waiting.current = null
    if (event) trigger.current?.dispatchEvent(event)
  }, [mounted])
  const ask = (event: Event): void => {
    if (mounted) {
      trigger.current?.dispatchEvent(event)
      return
    }
    waiting.current = event
    setMounted(true)
  }
  return [mounted, trigger, ask] as const
}

/**
 * Mark done and ⋯ at a row's end: 24 px to hit (WCAG 2.2), without making the line taller, and the
 * hover of the app's other icon buttons.
 */
const ROW_BUTTON =
  '-my-1 flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-pressed hover:text-foreground'

/**
 * The small window's chat list (Liam): ⌘\ or ⌘K's Show sidebar opens it as a modal, with its
 * search ready to type in. Picking a chat (the store's openChat), Esc, ⌘\ again or a click beside
 * it puts it away. Esc clears a search first, as in the sidebar.
 */
export function ChatListDialog({ available }: { available: boolean }) {
  const wanted = useStore((s) => s.sidebarModal)
  const open = wanted && available
  const close = (): void => useStore.setState({ sidebarModal: false })
  // Its Settings, or anything else that leaves the chat, closes it for good, not until you're back.
  useEffect(() => {
    if (wanted && !available) close()
  }, [wanted, available])
  const toggleKeys = useStore((s) => s.settings?.windowShortcuts['toggle-sidebar'])
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        // The search box takes the keyboard (Sidebar), not the first button.
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          useStore.getState().focusComposer()
        }}
        onEscapeKeyDown={(e) => {
          const box = document.activeElement
          if (box instanceof HTMLInputElement && box.value) e.preventDefault()
        }}
        onKeyDown={(e) => {
          if (!toggleKeys || toAccelerator(e.nativeEvent) !== toggleKeys) return
          e.preventDefault()
          close()
        }}
        // Wider and taller than the sidebar, with more room round the edges, so it breathes (Liam).
        className="flex h-[min(38rem,calc(100%-5rem))] w-[min(26rem,calc(100%-3rem))] flex-col gap-0 overflow-hidden rounded-xl bg-popover p-0"
      >
        <DialogTitle className="sr-only">Chats</DialogTitle>
        <Sidebar inDialog />
      </DialogContent>
    </Dialog>
  )
}

/**
 * A row's box as an item of the list (10x hunt): only the rows near the screen are drawn, so each
 * says where it is, and VoiceOver reads "3 of 3,000" rather than counting what's drawn. On a box
 * around the row, so the row itself needn't draw again when its place changes.
 */
const listItem = (pos: number, size: number) =>
  ({ role: 'listitem', 'aria-posinset': pos, 'aria-setsize': size }) as const

/** Scrolled less than this, the list counts as at its top, where a new chat shows rather than the view holding. */
const NEAR_TOP = 8

/** Each search answer's own number, so a new answer counts as a new list (`listView`). */
const answers = new WeakMap<object, number>()
let lastAnswer = 0
const answerNumber = (results: object): number => {
  const known = answers.get(results)
  if (known !== undefined) return known
  answers.set(results, ++lastAnswer)
  return lastAnswer
}

/**
 * The chat list: the expanded window's sidebar, or inside ChatListDialog in the small window.
 * Archived chats fold away at the bottom, under Done (Liam). It can show one project's or folder's
 * chats (8.7), until you clear it.
 */
export function Sidebar({ inDialog = false }: { inDialog?: boolean }) {
  const allChats = useStore((s) => s.chats)
  const projects = useStore((s) => s.projects)
  const filter = useStore((s) => s.chatFilter)
  const setChatFilter = useStore((s) => s.setChatFilter)
  const newChatKeys = useStore((s) => s.settings?.windowShortcuts['new-chat'])
  // When you last changed the search, for its date filters' "today" (11.3).
  const [search, setSearch] = useState({ query: '', at: 0 })
  const query = search.query
  // The row ↑ and ↓ moved to in the small window's list; a new search starts again at its first result.
  const [moved, setMoved] = useState<string | null>(null)
  const setQuery = (next: string): void => {
    setSearch({ query: next, at: Date.now() })
    setMoved(null)
  }
  const results = useSearch(searchIn(query, filter))
  const searchBox = useRef<HTMLInputElement>(null)
  const currentChatId = useStore((s) => s.currentChatId)
  const openChat = useStore((s) => s.openChat)
  // ⌥⌘F (search-chats) asked for the search box, maybe before the window had grown to show it.
  const searchWanted = useStore((s) => s.chatSearchWanted)
  useEffect(() => {
    if (inDialog) searchBox.current?.focus()
  }, [inDialog])
  useEffect(() => {
    if (!searchWanted) return
    searchBox.current?.focus()
    searchBox.current?.select()
    useStore.setState({ chatSearchWanted: false })
  }, [searchWanted])
  // `/` goes to the search box when you aren't typing somewhere (Liam's list), as on GitHub.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      const target = e.target instanceof HTMLElement ? e.target : null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (document.querySelector('[role="dialog"], [role="menu"]')) return
      e.preventDefault()
      searchBox.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
  const searchKeys = useStore((s) => s.settings?.windowShortcuts['search-chats'])
  // A filter picked from the menu or taken out by its chip (11.3), with the search ready for more.
  const changeSearch = (next: string): void => {
    setQuery(next)
    searchBox.current?.focus()
  }
  const [showArchived, setShowArchived] = useState(false)
  // Snoozed (shared/snooze.ts) folds away at the end of the list, above Done (Liam).
  const [showSnoozed, setShowSnoozed] = useState(false)
  // Opened, Done goes to the list's top, so its chats show rather than open out of sight (Liam).
  // To where it sits in the list, under the last chat: it may be held at the bottom of the view,
  // where scrollIntoView() would take it as it is. The list is the rows' offsetParent.
  const scrollToDone = useCallback((): void => {
    const el = list.current
    const rows = inner.current
    if (!el || !rows) return
    el.scrollTo({ top: rows.offsetTop + rows.offsetHeight, behavior: reducedMotion() ? 'auto' : 'smooth' })
  }, [])
  useEffect(() => {
    if (showArchived) scrollToDone()
  }, [showArchived, scrollToDone])
  const selection = useStore((s) => s.chatSelection)
  const setChatSelection = useStore((s) => s.setChatSelection)
  const list = useRef<HTMLDivElement>(null)
  // The row at the top of what you see, and how far above or below the top it is (see below).
  const anchor = useRef<Anchor | null>(null)
  const readAnchor = useRef<() => Anchor | null>(() => null)
  useEffect(() => {
    const el = list.current
    if (!el) return
    const scrolled = (): void => {
      anchor.current = readAnchor.current()
    }
    el.addEventListener('scroll', scrolled, { capture: true, passive: true })
    return () => el.removeEventListener('scroll', scrolled, { capture: true })
  }, [])
  // What's picked goes with what the list shows: a new search or filter starts again, and so does
  // leaving the list (Settings, the small window), so ⌘K's Tag chat… and Esc never act on chats
  // you can't see.
  useEffect(() => () => setChatSelection(NO_SELECTION), [query, filter, setChatSelection])

  // The headings go by the day, so a list drawn before midnight says "Today" for today.
  const day = new Date(useMinute()).toDateString()
  const { chats, listed, snoozed, archived, headings } = useMemo(() => {
    const chats = allChats.filter((c) => inFilter(c, filter, projects))
    const listed = sidebarOrder(chats)
    // The soonest back first.
    const snoozed = chats
      .filter((c) => c.snoozedUntil !== null && !c.archivedAt && !unlisted(c))
      .sort((a, b) => a.snoozedUntil! - b.snoozedUntil!)
    const archived = chats.filter((c) => c.archivedAt && !unlisted(c))
    // Date headings, keyed by the first chat under each.
    const headings = new Map(groupByDate(listed).map((g) => [g.items[0]!.id, g.label]))
    return { chats, listed, snoozed, archived, headings }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `day`, so the headings start again at midnight
  }, [allChats, filter, projects, day])
  // Every row would say the same while the list shows one project or folder, so none do; a tag
  // filter still shows each chat's project.
  const placeOf = (chat: Chat): Place | null | undefined =>
    filter?.kind === 'project' || filter?.kind === 'folder' ? undefined : chatPlace(chat, projects)
  // Search results include archived chats; a result for a chat that's just been deleted is skipped.
  // Chats whose project, folder or tag matches come after (8.7, 11.2): "mangle" finds the ones in
  // ~/dev/mangle. Only by the text searched for, and only those passing its filters (11.3).
  const found = useMemo(() => {
    if (!results) return []
    const byId = new Map(chats.map((c) => [c.id, c]))
    const searched = results.flatMap((r) => {
      const chat = byId.get(r.chatId)
      return chat ? [{ chat, snippet: r.snippet }] : []
    })
    const { text, filters } = parseSearch(query, search.at)
    const inSearched = new Set(searched.map((f) => f.chat.id))
    return [
      ...searched,
      ...listed
        .filter((c) => !inSearched.has(c.id) && passesHere(c, filters) && placeMatches(c, text, projects))
        .map((chat) => ({ chat, snippet: null })),
    ]
  }, [results, chats, listed, query, search.at, projects])
  // The rows in order, for ⇧-click's runs and ⌘A (11.8).
  const shown = useMemo(
    () =>
      (results
        ? found.map((f) => f.chat)
        : [...listed, ...(showSnoozed ? snoozed : []), ...(showArchived ? archived : [])]
      ).map((c) => c.id),
    [results, found, listed, snoozed, showSnoozed, archived, showArchived],
  )
  // Each row's place in the list, which it tells VoiceOver.
  const position = useMemo(() => new Map(shown.map((id, i) => [id, i + 1])), [shown])
  const picked = inOrder(selection.ids, shown).flatMap((id) => chats.find((c) => c.id === id) ?? [])
  // In the small window's list, ↑ and ↓ go through the rows from the search box and Return opens
  // one (Liam), as in ⌘K. Not in the sidebar, where the search box is beside the chat.
  const highlighted = inDialog ? highlightedRow(shown, moved, results !== null, currentChatId) : null
  const highlightedTitle = highlighted ? chats.find((c) => c.id === highlighted)?.title : undefined
  const stepKeys = (e: ReactKeyboardEvent<HTMLElement>): void => {
    if (!inDialog || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
    // Only from the search box and the list itself, not a row's buttons, menus or rename box.
    if (e.target !== searchBox.current && e.target !== list.current) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setMoved(stepRow(shown, highlighted, e.key === 'ArrowDown' ? 1 : -1))
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing && highlighted) {
      e.preventDefault()
      void openChat(highlighted)
    }
  }
  // ⌘-click adds a chat or takes it out, ⇧-click picks a run, as in Finder; a plain click lets go.
  // The same function each time, reading the rows as they are when it's called, so rows needn't
  // draw again for it.
  const shownNow = useRef(shown)
  useLayoutEffect(() => {
    shownNow.current = shown
  }, [shown])
  const pick = useCallback((chat: Chat, e: MouseEvent): boolean => {
    const { chatSelection, currentChatId: current, setChatSelection: select } = useStore.getState()
    if (!e.metaKey && !e.shiftKey) {
      if (chatSelection.ids.length > 0) select(NO_SELECTION)
      return false
    }
    const rows = shownNow.current
    select(
      e.shiftKey ? selectRun(chatSelection, rows, chat.id, current) : toggleChat(chatSelection, rows, chat.id, current),
    )
    // So ⌘A, Esc and ⌘⌫ reach the list.
    list.current?.focus()
    return true
  }, [])

  // What every row reads, read here once.
  const deleteKeys = useStore((s) => s.settings?.windowShortcuts['delete-chat'])
  const compact = useStore((s) => s.settings?.density === 'compact')
  const models = useStore((s) => s.models)
  const usual = useStore((s) => s.defaultModel)
  const providers = useStore((s) => s.providers)
  const accounts = useStore((s) => s.settings?.accounts)
  const sharing = useMemo(
    () => ({ filter, deleteKeys, compact, models, usual, providers, accounts }),
    [filter, deleteKeys, compact, models, usual, providers, accounts],
  )

  // The list draws only the rows near the screen (10x hunt), as the message list does: each chat
  // with the date heading over it, Done and what's under it, or a search's results.
  const entries = useMemo(
    () =>
      sidebarEntries({
        found: results ? found : null,
        listed,
        snoozed,
        archived,
        headings,
        showSnoozed,
        showArchived,
      }),
    [results, found, listed, snoozed, headings, archived, showSnoozed, showArchived],
  )
  // The row with the keyboard, kept drawn while you scroll away from it (its rename box too). A ref,
  // not state: drawing the list again as a press moves the keyboard to a row would move rows
  // under the pointer between its mousedown and its click or right-click, which Chromium then
  // sends to the list instead.
  const focused = useRef<string | null>(null)
  const indexOf = (id: string | null): number => entryIndex(entries, id)
  // Drawn wherever they are: the open chat and ↑ and ↓'s row (so they can scroll into view) and the
  // one with the keyboard. Done too, which stays in view at the bottom of the list.
  const doneIndex = entries.findIndex((e) => e.kind === 'done')
  const kept = [indexOf(currentChatId), indexOf(highlighted), doneIndex].filter((i) => i !== -1)
  const keyIndex = useMemo(() => new Map(entries.map((e, i) => [e.key, i])), [entries])
  const keptToo = (): number[] => {
    // Only while it still has the keyboard: a row taken away takes the focus with it, unannounced.
    const at =
      focused.current !== null && list.current?.contains(document.activeElement) && keyIndex.get(focused.current)
    return typeof at === 'number' ? [at] : []
  }
  // The React Compiler would skip this component, but the app doesn't use it; the virtualiser
  // re-renders the list itself when it scrolls or measures a row.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => list.current,
    getItemKey: (index) => entries[index]!.key,
    estimateSize: (index) => entryHeight(entries[index]!, compact),
    rangeExtractor: (range) =>
      [...new Set([...defaultRangeExtractor(range), ...kept, ...keptToo()])].sort((a, b) => a - b),
    // Rows past the edge are drawn ahead, so Tab and VoiceOver find the next one before it's needed.
    overscan: 10,
    useFlushSync: false,
  })
  // The rows' own box, inside the scrolled list: the rows above Done (or all of them), and the
  // box that holds those, Done and the rows under it.
  const inner = useRef<HTMLDivElement | null>(null)
  const allRows = useRef<HTMLDivElement | null>(null)
  // A row that grows or shrinks by itself (its activity line comes as a reply starts, and goes) is
  // placed again at once. The virtualiser hears of it before the frame is painted but draws the
  // list again only after, and for that frame the row would cover the one below it. A change to a
  // row's own content is caught as it's made (a MutationObserver runs straight after), anything
  // else, like the text size, before it's painted (a ResizeObserver).
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const drawnSize = useRef(new WeakMap<Element, number>())
  useLayoutEffect(() => {
    for (const item of virtualizer.getVirtualItems()) {
      const node = virtualizer.elementsCache.get(item.key)
      if (node) drawnSize.current.set(node, item.size)
    }
  })
  const placeAgain = useCallback(
    (nodes: Iterable<Element>): void => {
      let stale = false
      for (const node of nodes) {
        const drawn = drawnSize.current.get(node)
        if (!(node instanceof HTMLElement) || !node.isConnected || drawn === undefined) continue
        if (Math.abs(node.offsetHeight - drawn) < 0.5) continue
        virtualizer.resizeItem(virtualizer.indexFromElement(node), node.offsetHeight)
        drawnSize.current.set(node, node.offsetHeight)
        stale = true
      }
      if (stale) flushSync(redraw)
    },
    [virtualizer],
  )
  const resized = useRef<ResizeObserver | null>(null)
  useEffect(() => {
    const rows = allRows.current
    if (!rows) return
    // Only the items whose content changed: ones coming and going are measured as they're drawn.
    const changed = new MutationObserver((records) => {
      const items = new Set<Element>()
      for (const { target } of records) {
        const node = (target instanceof Element ? target : target.parentElement)?.closest('[data-index]')
        if (node && rows.contains(node)) items.add(node)
      }
      placeAgain(items)
    })
    changed.observe(rows, { subtree: true, childList: true, characterData: true, attributeFilter: ['class'] })
    return () => {
      changed.disconnect()
      resized.current?.disconnect()
    }
  }, [placeAgain])
  const measureItem = useCallback(
    (node: HTMLDivElement | null) => {
      virtualizer.measureElement(node)
      if (!node) return
      resized.current ??= new ResizeObserver((seen) => {
        for (const { target } of seen) if (!target.isConnected) resized.current?.unobserve(target)
        placeAgain(seen.map(({ target }) => target))
      })
      resized.current.observe(node)
    },
    [placeAgain, virtualizer],
  )

  // While Done is held at the bottom of the view, rather than under the last chat, it has a line
  // above it, and the rows are cut off at its top: the window is see-through (vibrancy), so no
  // colour behind Done would hide the rows scrolling under it. The cut is a scroll-driven animation
  // (styles.css, .done-cut), which the compositor keeps in step with the scroll; set from the scroll
  // event, it fell a frame or more behind a fast scroll. It runs from `--done-from`, how far the
  // list is scrolled when the rows' top reaches Done's top, for as long as the rows are. Set on the
  // elements, so scrolling doesn't draw the list again. Measured with rects, which keep the
  // fractions that offsetTop and offsetHeight round away (Done is 40.23px tall at 100%), and put
  // in the list's own pixels, not the screen's, which are smaller while the small window's list
  // zooms in. Rounded to Chromium's layout unit, 1/64px, so a scroll doesn't change it by a hair
  // of float error, which would restart the animations.
  const doneBox = useRef<HTMLDivElement | null>(null)
  // The same each time, or React would take it off and put it back on every draw.
  const doneRef = useCallback(
    (node: HTMLDivElement | null) => {
      doneBox.current = node
      measureItem(node)
    },
    [measureItem],
  )
  const markStuck = useCallback((): void => {
    const box = doneBox.current
    const rows = inner.current
    const el = list.current
    if (!rows || !el || !box) return
    const view = el.getBoundingClientRect()
    const scale = view.height / parseFloat(getComputedStyle(el).height) || 1
    const rowsRect = rows.getBoundingClientRect()
    const top = (rowsRect.top - view.top) / scale + el.scrollTop
    const room = (view.height - box.getBoundingClientRect().height) / scale
    const from = `${Math.round((top - room) * 64) / 64}px`
    if (rows.style.getPropertyValue('--done-from') !== from) rows.style.setProperty('--done-from', from)
    const stuck = top + rowsRect.height / scale - (el.scrollTop + room) > 0.5
    if (stuck !== box.hasAttribute('data-stuck')) box.toggleAttribute('data-stuck', stuck)
  }, [])
  useLayoutEffect(markStuck)
  useEffect(() => {
    const el = list.current
    if (!el) return
    const seen = new ResizeObserver(markStuck)
    seen.observe(el)
    el.addEventListener('scroll', markStuck, { passive: true })
    return () => {
      seen.disconnect()
      el.removeEventListener('scroll', markStuck)
    }
  }, [markStuck])

  // What you're looking at stays put when rows come or go above it: a new chat, or one a reply
  // moves to the top. Chromium keeps a list's place itself (scroll anchoring), but not for rows
  // placed by `top`, so the list does it: it keeps the row at the top of the view and how far
  // it's scrolled past, and after a change scrolls so that row is where it was (or the row after
  // it, when it's the one that moved: `heldEntry`). Not at the top or within a few pixels of it,
  // where new chats should show, nor across a search or a filter, which change the whole list. Each
  // search is a list of its own, and each answer to it: a tag or folder that matches shows at once,
  // the chats whose words match when the answer comes, so editing a search starts afresh both times.
  const listView = `${JSON.stringify(filter)} ${results ? `search ${JSON.stringify(query)} ${answerNumber(results)}` : 'list'}`
  /** Where the rows start in the list's scrolled content (the search's live region is above them). */
  const rowsStart = (el: HTMLElement, rows: HTMLElement): number =>
    rows.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop
  useLayoutEffect(() => {
    readAnchor.current = () => {
      const el = list.current
      if (!el || !inner.current || el.scrollTop < NEAR_TOP) return null
      const top = el.scrollTop - rowsStart(el, inner.current)
      const item = virtualizer.getVirtualItemForOffset(top)
      return item ? anchorAt(entries, item.index, top - item.start, listView) : null
    }
  })
  const shownBefore = useRef<{ view: string; entries: Entry[] }>({ view: '', entries: [] })
  useLayoutEffect(() => {
    // A row that gained or lost the date heading over it changed size. The virtualiser's own
    // observer hears of that a frame later, and the rows below would jump then, so the rows drawn
    // are measured now, before they're painted. Its measureElement() would give back the size it
    // has for a row it knows.
    for (const item of virtualizer.getVirtualItems()) {
      const node = virtualizer.elementsCache.get(item.key)
      if (node instanceof HTMLElement && node.isConnected && node.offsetHeight !== item.size)
        virtualizer.resizeItem(item.index, node.offsetHeight)
    }
    const el = list.current
    const held = anchor.current && anchor.current.view === listView ? anchor.current : null
    const hold = held ? heldEntry(entries, keyIndex, held) : null
    // Rows drawn just now were measured as they went on the page, which moves the ones below
    // them: getTotalSize() works the starts out again before they're read.
    virtualizer.getTotalSize()
    const item = hold ? virtualizer.measurementsCache[hold.index] : undefined
    if (el && inner.current && item && hold) {
      const heading = hold.pastHeading
        ? virtualizer.elementsCache.get(item.key)?.querySelector<HTMLElement>('[data-heading]')
        : null
      const want = rowsStart(el, inner.current) + item.start + hold.past + (heading?.offsetHeight ?? 0)
      if (Math.abs(el.scrollTop - want) >= 1) el.scrollTop = want
    }
    anchor.current = readAnchor.current()
    // Chats that just came fade in; rows that moved go straight to their new places (fadeIn). Not
    // as a search or filter swaps every row.
    if (shownBefore.current.view === listView)
      for (const key of cameRows(shownBefore.current.entries, entries)) {
        const node = virtualizer.elementsCache.get(key)
        if (node) fadeIn(node)
      }
    shownBefore.current = { view: listView, entries }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- after the entries change, not each draw
  }, [entries])

  const renderEntry = (entry: Entry, index: number): ReactNode => {
    switch (entry.kind) {
      case 'snoozed':
        return (
          // Like Done, but in the flow at the end of the list: it isn't held at the bottom.
          <div role="listitem">
            <button
              type="button"
              aria-expanded={showSnoozed}
              aria-label={`Snoozed, ${snoozed.length} ${snoozed.length === 1 ? 'chat' : 'chats'}`}
              onClick={() => setShowSnoozed(!showSnoozed)}
              className="flex w-full items-center justify-between px-2 pt-3 pb-3 text-2xs font-medium text-muted-foreground hover:text-foreground"
            >
              Snoozed
              <span className="flex items-center gap-1 tabular-nums">
                {snoozed.length}
                <ChevronRightIcon className={cn('size-3 transition-transform', showSnoozed && 'rotate-90')} />
              </span>
            </button>
          </div>
        )
      case 'done':
        return (
          // An item of its own, as a list holds only its items; not counted among the chats.
          <div role="listitem">
            <button
              type="button"
              aria-expanded={showArchived}
              // Its text alone reads "Done3".
              aria-label={`Done, ${archived.length} ${archived.length === 1 ? 'chat' : 'chats'}`}
              // Open and held at the bottom, with its chats out of sight below, it goes to them rather
              // than closing (Liam): that's what you'd click it for there.
              onClick={() => {
                if (showArchived && doneBox.current?.hasAttribute('data-stuck')) scrollToDone()
                else setShowArchived(!showArchived)
              }}
              className="flex w-full items-center justify-between px-2 pt-3 pb-3 text-2xs font-medium text-muted-foreground hover:text-foreground"
            >
              Done
              {/* Its count and chevron at the end (Liam), under the rows' times. */}
              <span className="flex items-center gap-1 tabular-nums">
                {archived.length}
                <ChevronRightIcon className={cn('size-3 transition-transform', showArchived && 'rotate-90')} />
              </span>
            </button>
          </div>
        )
      case 'row':
        return (
          // The date heading inside the first row's item, as a list holds only its items: it's read
          // before that row.
          <div {...listItem(position.get(entry.chat.id) ?? 0, shown.length)}>
            {entry.heading && (
              <div
                // For the view to skip when a row takes it over at the top (heldEntry).
                data-heading
                className={cn('px-2 pb-1 text-2xs font-semibold text-muted-foreground', index === 0 ? 'pt-1' : 'pt-3')}
              >
                {entry.heading}
              </div>
            )}
            <ChatRow
              chat={entry.chat}
              searching={entry.searching}
              snippet={entry.snippet}
              place={placeOf(entry.chat)}
              pick={pick}
            />
          </div>
        )
    }
  }

  // The rows the virtualiser draws, split at Done (see the list below).
  const items = virtualizer.getVirtualItems()
  const totalSize = virtualizer.getTotalSize()
  const done = items.find((item) => item.index === doneIndex)
  const before = done ? items.filter((item) => item.index < done.index) : items
  const after = done ? items.filter((item) => item.index > done.index) : []
  const drawItem = (item: VirtualItem, offset: number): ReactNode => (
    <div
      key={item.key}
      data-index={item.index}
      data-entry={entries[item.index]!.key}
      ref={measureItem}
      className="absolute inset-x-0"
      style={{ top: item.start - offset }}
    >
      {renderEntry(entries[item.index]!, item.index)}
    </div>
  )

  return (
    <aside
      onKeyDown={stepKeys}
      className={cn('flex flex-col', inDialog ? 'min-h-0 flex-1' : 'w-64 shrink-0 border-r bg-sidebar')}
    >
      <HighlightedRow.Provider value={highlighted}>
        <RowShared.Provider value={sharing}>
          {/* VoiceOver hears the chat ↑ and ↓ reach, as it would a ⌘K row. The region is there from the
            start: one that appears with its text is often not read. */}
          {inDialog && (
            <div aria-live="polite" className="sr-only">
              {moved !== null && highlightedTitle}
            </div>
          )}
          {/* In line with the header beside it, and like it drags the window. */}
          <div
            className={cn('drag-region flex shrink-0 items-center gap-1', inDialog ? 'h-13 px-3 pt-1' : 'h-11 px-2')}
          >
            <FilterChip filter={filter} />
            <div className="flex-1" />
            <NewChatButton filter={filter} />
          </div>
          <div className={cn('flex flex-col gap-1.5', inDialog ? 'px-3 pb-3' : 'px-2 pb-2')}>
            {/* A filled box with no edge until it has the keyboard (Liam's list); Increase Contrast
            gives it one. `/` waits in it, and × clears what's typed. */}
            <div className="group/search flex items-center gap-1.5 rounded-lg border border-transparent bg-foreground/6 px-2 focus-within:border-foreground/60 contrast-more:border-input">
              <SearchIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <input
                ref={searchBox}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Escape') return
                  // Esc clears the search, then goes back to the composer, rather than hiding the window.
                  e.preventDefault()
                  if (query) setQuery('')
                  else useStore.getState().focusComposer()
                }}
                aria-keyshortcuts={searchKeys ? `/ ${searchKeys.replace(/Command/g, 'Meta')}` : '/'}
                placeholder={filter ? `Search ${filterName(filter, projects) ?? 'these'} chats` : 'Search chats'}
                className="h-7.5 w-full min-w-0 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
              />
              {query ? (
                <button
                  type="button"
                  aria-label="Clear the search"
                  title="Clear the search (Esc)"
                  onClick={() => changeSearch('')}
                  className="rounded-sm p-0.5 text-muted-foreground hover:bg-muted active:bg-pressed hover:text-foreground"
                >
                  <XIcon className="size-3" />
                </button>
              ) : (
                <kbd
                  aria-hidden
                  title={searchKeys ? `Search chats (/ or ${formatShortcut(searchKeys)})` : 'Search chats (/)'}
                  className="rounded border px-1 font-sans text-2xs leading-4 text-muted-foreground group-focus-within/search:hidden"
                >
                  /
                </kbd>
              )}
              <FilterMenu query={query} onChange={setQuery} input={searchBox} />
            </div>
            <FilterChips query={query} at={search.at} onChange={changeSearch} />
          </div>
          <div
            ref={list}
            tabIndex={-1}
            onKeyDown={(e) => {
              if (e.metaKey && e.key === 'a') setChatSelection({ ids: shown, anchor: shown[0] ?? null })
              else if (e.key === 'Escape' && picked.length > 0) setChatSelection(NO_SELECTION)
              else if (e.metaKey && e.key === 'Backspace' && picked.length > 0) useStore.getState().deleteChats(picked)
              else return
              e.preventDefault()
            }}
            onFocus={(e) => {
              focused.current = e.target.closest<HTMLElement>('[data-entry]')?.dataset.entry ?? null
            }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) focused.current = null
            }}
            // Its own scroll anchoring only (above), which the boxes in the flow could set off.
            className={cn(
              'relative flex flex-1 flex-col overflow-y-auto outline-none [overflow-anchor:none]',
              inDialog ? 'px-3' : 'px-2',
            )}
            // A row scrolled into view (the open chat, ↑ and ↓'s, Tab's) stops above Done, not under it.
            style={{ scrollPaddingBottom: done?.size }}
          >
            {results ? (
              <>
                {/* How many it found, for VoiceOver, as the list changes under the search box. */}
                <div aria-live="polite" className="sr-only">
                  {found.length === 1 ? '1 chat found' : `${found.length} chats found`}
                </div>
                {found.length === 0 && (
                  <EmptyState
                    icon={SearchXIcon}
                    title={`No chats match ${quoted(query)}`}
                    action={
                      <Button size="sm" variant="outline" onClick={() => changeSearch('')}>
                        Clear search
                      </Button>
                    }
                  />
                )}
              </>
            ) : (
              // Every chat snoozed: Snoozed says where they are.
              listed.length === 0 &&
              snoozed.length === 0 &&
              (filter ? (
                <EmptyState
                  title="No chats here yet"
                  action={
                    <Button size="sm" variant="outline" onClick={() => setChatFilter(null)}>
                      Show every chat
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={MessageSquareIcon}
                  title="No chats yet"
                  hint={newChatKeys && `${formatShortcut(newChatKeys)} starts one.`}
                />
              ))
            )}
            <div
              ref={allRows}
              // The chats as a list, for VoiceOver's rotor and "n of 3,000". It holds only items: a
              // date heading is in its first row's item, and Done is an item of its own.
              role={entries.length > 0 ? 'list' : undefined}
              aria-label={results ? 'Chats found' : 'Chats'}
              // With few chats, Done sits at the bottom of the list all the same: the box fills what's
              // left of it (under "No chats here yet" when every chat here is done).
              className={cn('flex shrink-0 flex-col', done ? 'grow' : 'pb-2', showArchived && 'pb-2')}
            >
              {/* The rows above Done, then Done in the flow, held at the bottom of the view while it's
                below it (sticky, which a row placed by `top` can't be), then the rows under it. The
                boxes are as tall as their rows, so every row is where the virtualiser has it. */}
              <div
                ref={(el) => {
                  inner.current = el
                }}
                className={cn('relative shrink-0 grow', done && 'done-cut-on')}
                // The rows' height, not this box's, which grows to fill the list when there are few.
                style={
                  { height: done?.start ?? totalSize, '--done-rows': `${done?.start ?? totalSize}px` } as CSSProperties
                }
              >
                {/* Cut off at Done's top while it's held at the bottom (styles.css, .done-cut). */}
                <div className="done-cut absolute inset-x-0">
                  <div className="done-cut-clip absolute inset-0">
                    <div className="done-cut-back absolute inset-x-0">
                      <div className="done-cut-rows absolute inset-0">{before.map((item) => drawItem(item, 0))}</div>
                    </div>
                  </div>
                </div>
              </div>
              {done && (
                <div
                  ref={doneRef}
                  data-index={done.index}
                  data-entry={entries[done.index]!.key}
                  // Out to the list's edges, with a line above while it's held at the bottom: there all
                  // along, so Done's height doesn't change as it's held and let go.
                  className={cn(
                    'sticky bottom-0 z-10 shrink-0 border-t border-transparent data-stuck:border-border',
                    inDialog ? '-mx-3 px-3' : '-mx-2 px-2',
                  )}
                >
                  {renderEntry(entries[done.index]!, done.index)}
                </div>
              )}
              {done && (
                <div className="relative shrink-0" style={{ height: totalSize - done.end }}>
                  {after.map((item) => drawItem(item, done.end))}
                </div>
              )}
            </div>
          </div>
          {picked.length > 0 && (
            <SelectionBar
              picked={picked}
              all={
                picked.length < shown.length ? () => setChatSelection({ ids: shown, anchor: shown[0] ?? null }) : null
              }
            />
          )}
          <button
            type="button"
            onClick={() => runCommand('open-settings')}
            // Its icon in line with the rows' text.
            className={cn(
              'flex items-center gap-2 border-t text-xs text-muted-foreground hover:text-foreground',
              inDialog ? 'px-5 py-3' : 'px-4 py-2.5',
            )}
          >
            <SettingsIcon className="size-3.5" /> Settings
          </button>
        </RowShared.Provider>
      </HighlightedRow.Provider>
    </aside>
  )
}

/**
 * What you can do to the chats picked in the list (11.8): archive or unarchive, bookmark or not,
 * tag, export and delete them, each with one Undo. `all` picks every chat the list shows.
 */
function SelectionBar({ picked, all }: { picked: Chat[]; all: (() => void) | null }) {
  const { archiveChats, bookmarkChats, deleteChats, openPalette, setChatSelection, snoozeChats, snoozeWith } =
    useStore.getState()
  const archived = picked.every((c) => c.archivedAt)
  const snoozed = picked.every((c) => c.snoozedUntil !== null)
  const bookmarked = picked.every((c) => c.pinned !== null)
  const action = (label: string, icon: ReactNode, run: () => void) => (
    <Button size="icon-xs" variant="ghost" aria-label={label} title={label} onClick={run}>
      {icon}
    </Button>
  )
  return (
    <div role="toolbar" aria-label="Selected chats" className="flex flex-col gap-1 border-t px-3 py-2">
      <div className="flex items-center gap-2 text-xs">
        <span className="flex-1 font-medium">
          {picked.length} chat{picked.length === 1 ? '' : 's'} selected
        </span>
        {all && (
          <button type="button" onClick={all} className="text-muted-foreground hover:text-foreground">
            Select all
          </button>
        )}
        <button
          type="button"
          aria-label="Clear the selection"
          title="Clear the selection (Esc)"
          onClick={() => setChatSelection(NO_SELECTION)}
          className="rounded-sm p-0.5 text-muted-foreground hover:bg-muted active:bg-pressed hover:text-foreground"
        >
          <XIcon className="size-3" />
        </button>
      </div>
      <div className="flex items-center gap-0.5">
        {archived
          ? action('Mark not done', <CircleIcon />, () => archiveChats(picked, false))
          : action('Mark done', <CircleCheckIcon />, () => archiveChats(picked, true))}
        {bookmarked
          ? action('Remove bookmarks', <BookmarkXIcon />, () => bookmarkChats(picked, false))
          : !archived && action('Bookmark', <BookmarkIcon />, () => bookmarkChats(picked, true))}
        {action('Tags…', <TagIcon />, () => openPalette('tags'))}
        {snoozed
          ? action('Unsnooze', <AlarmClockOffIcon />, () => snoozeChats(picked, null))
          : action('Snooze…', <AlarmClockIcon />, () => snoozeWith(picked))}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-xs" variant="ghost" aria-label="Export…" title="Export…">
              <DownloadIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onSelect={() => exportChats(picked, 'markdown')}>Markdown files…</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => exportChats(picked, 'pockagent')}>pockagent export…</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="flex-1" />
        {action('Delete', <Trash2Icon className="text-destructive" />, () => deleteChats(picked))}
      </div>
    </div>
  )
}

/**
 * The sidebar's filter (8.7): "All chats", or a project, folder or tag (11.2), picked from your
 * projects, the folders chats are linked to and your tags. × goes back to all.
 */
function FilterChip({ filter }: { filter: ChatFilter | null }) {
  const chats = useStore((s) => s.chats)
  const projects = useStore((s) => s.projects)
  const home = useStore((s) => s.home)
  const setChatFilter = useStore((s) => s.setChatFilter)
  const choices = filterChoices(chats, projects, home)
  if (!filter && choices.length === 0) return null
  // A project since deleted shows as gone until you clear it.
  const name = filter ? (filterName(filter, projects) ?? 'A project you deleted') : 'All chats'
  return (
    <div className="flex items-center gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Showing ${name}`}
            title={`Showing ${name}`}
            className={cn(
              'flex min-w-0 items-center gap-1 rounded-full border px-2 py-0.5 text-2xs hover:bg-muted active:bg-pressed',
              filter ? 'border-brand/50 text-foreground' : 'text-muted-foreground',
            )}
          >
            <FilterIcon filter={filter} className="size-3 shrink-0" />
            <span className="truncate">{name}</span>
            <ChevronDownIcon className="size-3 shrink-0" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-[60vh] w-64 overflow-y-auto">
          <DropdownMenuItem onSelect={() => setChatFilter(null)}>All chats</DropdownMenuItem>
          {choices.map((choice) => (
            <DropdownMenuItem
              key={filterKey(choice.filter)}
              onSelect={() => setChatFilter(choice.filter)}
              title={choice.where}
            >
              <FilterIcon filter={choice.filter} />
              <span className="min-w-0 flex-1 truncate">{choice.name}</span>
              <span className="text-xs text-muted-foreground">{choice.chats}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {filter && (
        <button
          type="button"
          aria-label="Show all chats"
          title="Show all chats"
          onClick={() => setChatFilter(null)}
          className="rounded-sm p-0.5 text-muted-foreground hover:bg-muted active:bg-pressed hover:text-foreground"
        >
          <XIcon className="size-3" />
        </button>
      )}
    </div>
  )
}

/**
 * New, at the end of the filter's row (Liam's list), as ⌘N does. While the sidebar shows a project's
 * chats it starts one there, with the project's defaults (8.6), as "New chat in …" under the search
 * did.
 */
function NewChatButton({ filter }: { filter: ChatFilter | null }) {
  const project = useStore((s) => (filter?.kind === 'project' ? s.projects.find((p) => p.id === filter.id) : null))
  const newChatInProject = useStore((s) => s.newChatInProject)
  const hint = useShortcutHint('new-chat')
  const keys = useStore((s) => s.settings?.windowShortcuts['new-chat'])
  // The name VoiceOver reads is the words; the keys go in aria-keyshortcuts, as the search box's do.
  const name = project ? `New chat in ${project.name}` : 'New chat'
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={name}
          aria-keyshortcuts={keys?.replace(/Command/g, 'Meta')}
          onClick={() => (project ? void newChatInProject(project.id) : runCommand('new-chat'))}
          className="flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-2xs text-foreground hover:bg-muted active:bg-pressed"
        >
          <PlusIcon className="size-3" />
          New
        </button>
      </TooltipTrigger>
      {/* Below, so it doesn't cover the chat's title in the header above. */}
      <TooltipContent side="bottom">
        {name}
        {project ? '' : hint}
      </TooltipContent>
    </Tooltip>
  )
}

/**
 * A mark for a chat's pull request's checks that passed or failed (15.5), until it's seen. A chat
 * without a worktree of its own has no notice, so a merge it's waiting for with a failed check is
 * marked instead, while it is (group B review).
 */
function checksMark(chat: Chat, makesWay: string, mergeFailed?: MergeRequest): ReactNode {
  const pr = watchedPr(chat.worktree)
  const notice = pr?.state === 'OPEN' ? pr.checksNotice : undefined
  if (!notice && mergeFailed?.failed?.length) {
    const failed = {
      head: mergeFailed.head,
      checks: 'failing' as const,
      failed: mergeFailed.failed,
      link: mergeFailed.url,
    }
    return (
      <CircleXIcon
        aria-label={checksNoticeText(mergeFailed.pr, failed)}
        className={cn('ml-2 size-3 shrink-0', makesWay)}
        style={{ color: 'var(--tag-0)' }}
      />
    )
  }
  if (!pr || !notice || notice.seen) return null
  const failed = notice.checks === 'failing'
  const Icon = failed ? CircleXIcon : CircleCheckIcon
  return (
    <Icon
      aria-label={checksNoticeText(pr.number, notice)}
      className={cn('ml-2 size-3 shrink-0', makesWay)}
      style={{ color: failed ? 'var(--tag-0)' : 'var(--tag-2)' }}
    />
  )
}

/** The number of a chat's branch's pull request that merged (15.3b), or null. */
function mergedPr(chat: Chat): number | null {
  const pr = watchedPr(chat.worktree)
  return pr?.merged ? pr.number : null
}
