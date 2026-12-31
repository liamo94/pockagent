import type { ReactNode } from 'react'
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowUpIcon,
  AtSignIcon,
  AppWindowIcon,
  BookTextIcon,
  BookmarkIcon,
  BrainIcon,
  CheckCheckIcon,
  ClipboardPasteIcon,
  CopyIcon,
  CpuIcon,
  DeleteIcon,
  EllipsisIcon,
  EyeOffIcon,
  GlobeIcon,
  HistoryIcon,
  KeyboardIcon,
  ListChecksIcon,
  MessageSquareIcon,
  MousePointerClickIcon,
  PanelLeftIcon,
  PaperclipIcon,
  PencilIcon,
  RefreshCwIcon,
  SearchIcon,
  SendIcon,
  SettingsIcon,
  SquareSlashIcon,
  SquareTerminalIcon,
  TextCursorInputIcon,
  TimerIcon,
  Trash2Icon,
  WrapTextIcon,
  XIcon,
} from 'lucide-react'
import { COMMANDS, GLOBAL_COMMANDS, isCommandId, type CommandContext } from '@shared/commands'
import { SLASH_BUILTINS, slashTitle, slashUnavailable, takesText } from '@shared/slash-commands'
import { fuzzySort } from '@shared/fuzzy'
import { shortcutRows, type ShortcutRow } from '@shared/shortcuts'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { runCommand, runFromPalette, useCommandContext } from '@/lib/commands'
import { runSlash } from '@/lib/slash-run'
import { formatShortcut, shortcutKeys } from '@/lib/format'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { anyCommandIcon } from './palette/icons'
import { Matched } from './palette/matched'

type KeyRow = ShortcutRow & { icon: ReactNode }

/** Keys that aren't commands, so they're not in the command list or Settings. */
const TYPING_KEYS: KeyRow[] = [
  { id: 'send', icon: <SendIcon />, title: 'Send message, or queue it while a reply streams', keys: 'Enter' },
  { id: 'new-line', icon: <WrapTextIcon />, title: 'New line', keys: 'Shift+Enter' },
  {
    id: 'background',
    icon: <TimerIcon />,
    title: 'Do it in the background, in a new chat that pings you when done',
    keys: 'Alt+Enter',
  },
  { id: 'history-back', icon: <HistoryIcon />, title: 'Earlier message you sent, from an empty composer', keys: 'Up' },
  { id: 'history-forward', icon: <HistoryIcon />, title: 'Later message you sent', keys: 'Down' },
  { id: 'slash', icon: <SquareSlashIcon />, title: 'Commands and saved prompts, at the start of a message', keys: '/' },
  { id: 'escape', icon: <EyeOffIcon />, title: 'Hide window, or close what’s open', keys: 'Escape' },
  {
    id: 'back',
    icon: <DeleteIcon />,
    title: 'Back from a command palette list, with the search empty',
    keys: 'Backspace',
  },
  { id: 'scope-commands', icon: <SquareTerminalIcon />, title: 'In the command palette, only commands', keys: '>' },
  { id: 'scope-chats', icon: <AtSignIcon />, title: 'In the command palette, only chats', keys: '@' },
  { id: 'scope-prompts', icon: <BookTextIcon />, title: 'In the command palette, only saved prompts', keys: '/' },
  { id: 'scope-models', icon: <CpuIcon />, title: 'In the command palette, only models', keys: '#' },
  { id: 'scope-settings', icon: <SettingsIcon />, title: 'In the command palette, only settings', keys: ',' },
  { id: 'list-models', icon: <CpuIcon />, title: 'In the command palette, every model, to switch', keys: 'model:' },
  {
    id: 'list-thinking',
    icon: <BrainIcon />,
    title: 'In the command palette, the thinking levels (or reasoning:)',
    keys: 'thinking:',
  },
  {
    id: 'argument',
    icon: <TextCursorInputIcon />,
    title: 'In the command palette, type into a command like Rename chat, or ask a model',
    keys: 'Tab',
  },
  {
    id: 'result-actions',
    icon: <EllipsisIcon />,
    title: 'In the command palette, what else you can do with a chat, model or prompt (or →)',
    keys: 'Command+Enter',
  },
]

/** Keys for the message ⌥↑ or ⌥↓ selected. Edit and regenerate only work where their buttons show. */
const MESSAGE_KEYS: KeyRow[] = [
  { id: 'copy', icon: <CopyIcon />, title: 'Copy it', keys: 'C' },
  { id: 'edit', icon: <PencilIcon />, title: 'Edit it (your last message)', keys: 'E' },
  { id: 'regenerate', icon: <RefreshCwIcon />, title: 'Regenerate it (the last reply)', keys: 'R' },
  { id: 'paste', icon: <ClipboardPasteIcon />, title: 'Paste it into the app you came from (a reply)', keys: 'P' },
  { id: 'open', icon: <PaperclipIcon />, title: 'Open its attachment, or list them', keys: 'O' },
  { id: 'bookmark', icon: <BookmarkIcon />, title: 'Bookmark it, or take its bookmark off', keys: 'B' },
  { id: 'deselect', icon: <ArrowLeftIcon />, title: 'Back to the composer', keys: 'Escape' },
]

/** Picking several chats in the expanded window's sidebar (11.8), as in Finder. */
const SIDEBAR_KEYS: KeyRow[] = [
  { id: 'pick', icon: <MousePointerClickIcon />, title: 'Pick a chat, or take it out', keys: 'Command+Click' },
  { id: 'run', icon: <ListChecksIcon />, title: 'Pick the chats down to this one', keys: 'Shift+Click' },
  { id: 'all', icon: <CheckCheckIcon />, title: 'Pick every chat the sidebar shows', keys: 'Command+A' },
  { id: 'delete', icon: <Trash2Icon />, title: 'Delete the chats picked, with Undo', keys: 'Command+Backspace' },
  { id: 'let-go', icon: <XIcon />, title: 'Let go of them', keys: 'Escape' },
]

/** Keys in the find bar (⌘F). */
const FIND_KEYS: KeyRow[] = [
  { id: 'next', icon: <ArrowDownIcon />, title: 'Next match', keys: 'Enter' },
  { id: 'previous', icon: <ArrowUpIcon />, title: 'Previous match', keys: 'Shift+Enter' },
  { id: 'next-g', icon: <ArrowDownIcon />, title: 'Next match', keys: 'Command+G' },
  { id: 'previous-g', icon: <ArrowUpIcon />, title: 'Previous match', keys: 'Shift+Command+G' },
  { id: 'close', icon: <XIcon />, title: 'Close the find bar', keys: 'Escape' },
]

/**
 * ⌘K's "Keyboard shortcuts…" page: every shortcut, read from the command list and Settings, and
 * the / commands. A search starting with / (where /help opens it) shows only those.
 */
export function ShortcutsPage({ query, close }: { query: string; close: (then: () => void) => void }) {
  const settings = useStore((s) => s.settings)
  const ctx = useCommandContext()
  if (!settings) return null
  if (query.startsWith('/')) return <SlashCommands query={query.slice(1)} ctx={ctx} close={close} />
  const commandRows = (rows: ShortcutRow[]): KeyRow[] => rows.map((r) => ({ ...r, icon: anyCommandIcon(r.id, ctx) }))
  const groups = [
    {
      heading: 'Anywhere',
      icon: <GlobeIcon />,
      rows: commandRows(shortcutRows(GLOBAL_COMMANDS, settings.shortcuts)),
      runs: true,
    },
    {
      heading: 'In pockagent',
      icon: <AppWindowIcon />,
      rows: commandRows(shortcutRows(COMMANDS, settings.windowShortcuts)),
      runs: true,
    },
    { heading: 'Selected message', icon: <MessageSquareIcon />, rows: MESSAGE_KEYS, runs: false },
    { heading: 'Several chats in the sidebar', icon: <PanelLeftIcon />, rows: SIDEBAR_KEYS, runs: false },
    { heading: 'Find in chat', icon: <SearchIcon />, rows: FIND_KEYS, runs: false },
    { heading: 'Typing', icon: <KeyboardIcon />, rows: TYPING_KEYS, runs: false },
  ]

  return (
    <>
      {groups.map(({ heading, icon, rows, runs }) => {
        const shown = fuzzySort(rows, query, (r) => r.title)
        return (
          shown.length > 0 && (
            <CommandGroup
              key={heading}
              heading={
                <span className="flex items-center gap-2 [&_svg]:size-3.5">
                  {icon}
                  {heading}
                  <span className="ml-auto font-normal tabular-nums opacity-70">{shown.length}</span>
                </span>
              }
            >
              {shown.map((row) => (
                // Picking a command runs it, if it applies right now.
                <CommandItem
                  key={row.id}
                  value={`${heading}:${row.id}`}
                  onSelect={() => close(() => runs && isCommandId(row.id) && runFromPalette(row.id))}
                  className="group/key"
                >
                  {row.icon}
                  <span className="min-w-0 flex-1">
                    <Matched text={row.title} query={query} />
                  </span>
                  <span className="sr-only">
                    , {formatShortcut(row.keys)}
                    {row.to && ` to ${formatShortcut(row.to)}`}
                  </span>
                  <span aria-hidden className="ml-auto flex shrink-0 items-center gap-1 pl-2">
                    <Keycaps keys={row.keys} />
                    {row.to && (
                      <>
                        <span className="text-xs text-muted-foreground">–</span>
                        <Keycaps keys={row.to} />
                      </>
                    )}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          )
        )
      })}
      <SlashCommands query={query} ctx={ctx} close={close} />
      {!query && (
        <CommandGroup>
          <CommandItem value="change-shortcuts" onSelect={() => close(() => runCommand('open-settings'))}>
            <SettingsIcon />
            Change shortcuts in Settings
          </CommandItem>
        </CommandGroup>
      )}
    </>
  )
}

/**
 * pockagent's own / commands, each with what it takes, at the start of a message. Picking one
 * runs it, or writes it in the composer when it needs text; one that can't run now says why.
 */
function SlashCommands({
  query,
  ctx,
  close,
}: {
  query: string
  ctx: CommandContext
  close: (then: () => void) => void
}) {
  const rows = SLASH_BUILTINS.map((b) => ({ builtin: b, title: slashTitle(b, ctx) }))
  const shown = fuzzySort(rows, query, (r) => [`${r.builtin.name} ${r.title}`, ...(r.builtin.aliases ?? [])].join('\n'))
  if (shown.length === 0) return null
  const pick = (row: (typeof rows)[number]): void =>
    close(() => {
      const state = useStore.getState()
      // Written in an empty composer to type the rest; otherwise its ⌘K command asks for it, so a
      // message you're writing isn't replaced.
      const drafted = !!state.drafts[state.currentChatId ?? '']?.text.trim()
      if (!takesText(row.builtin) || slashUnavailable(row.builtin, ctx) || drafted || ctx.view !== 'chat')
        return void runSlash(row.builtin, '')
      state.updateDraft(state.currentChatId, (d) => ({ ...d, text: `/${row.builtin.name} ` }))
      state.focusComposer()
    })
  return (
    <CommandGroup
      heading={
        <span className="flex items-center gap-2 [&_svg]:size-3.5">
          <SquareSlashIcon />/ commands, at the start of a message
          <span className="ml-auto font-normal tabular-nums opacity-70">{shown.length}</span>
        </span>
      }
    >
      {shown.map((row) => (
        <CommandItem key={row.builtin.name} value={`slash:${row.builtin.name}`} onSelect={() => pick(row)}>
          <SquareSlashIcon />
          <span className="min-w-0 flex-1">
            <Matched text={row.title} query={query} />
          </span>
          <code className="ml-auto shrink-0 pl-2 text-xs text-muted-foreground">
            /{row.builtin.name}
            {row.builtin.hint && ` ${row.builtin.hint}`}
          </code>
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

/** Each key on its own keycap, like the keyboard's: ⌃ ⌥ Space rather than ⌃⌥Space. */
function Keycaps({ keys }: { keys: string }) {
  return shortcutKeys(keys).map((key, i) => (
    <kbd
      key={i}
      className={cn(
        'inline-flex h-5.5 min-w-5.5 items-center justify-center rounded-[0.3rem] border border-b-2 bg-muted px-1.5 font-sans text-xs leading-none text-foreground/80',
        'group-data-[selected=true]/key:border-foreground/20 group-data-[selected=true]/key:bg-background group-data-[selected=true]/key:text-foreground',
      )}
    >
      {key}
    </kbd>
  ))
}
