import { SettingsIcon } from 'lucide-react'
import { COMMANDS, GLOBAL_COMMANDS, isCommandId } from '@shared/commands'
import { fuzzySort } from '@shared/fuzzy'
import { shortcutRows, type ShortcutRow } from '@shared/shortcuts'
import { CommandGroup, CommandItem, CommandShortcut } from '@/components/ui/command'
import { runCommand, runFromPalette } from '@/lib/commands'
import { formatShortcut } from '@/lib/format'
import { useStore } from '@/lib/store'

/** Keys that aren't commands, so they're not in the command list or Settings. */
const TYPING_KEYS: ShortcutRow[] = [
  { id: 'send', title: 'Send message, or queue it while a reply streams', keys: 'Enter' },
  { id: 'new-line', title: 'New line', keys: 'Shift+Enter' },
  { id: 'background', title: 'Do it in the background, in a new chat that pings you when done', keys: 'Alt+Enter' },
  { id: 'history-back', title: 'Earlier message you sent, from an empty composer', keys: 'Up' },
  { id: 'history-forward', title: 'Later message you sent', keys: 'Down' },
  { id: 'slash', title: 'Commands and saved prompts, at the start of a message', keys: '/' },
  { id: 'escape', title: 'Hide window, or close what’s open', keys: 'Escape' },
  { id: 'back', title: 'Back from a command palette list, with the search empty', keys: 'Backspace' },
  { id: 'scope-commands', title: 'In the command palette, only commands', keys: '>' },
  { id: 'scope-chats', title: 'In the command palette, only chats', keys: '@' },
  { id: 'scope-prompts', title: 'In the command palette, only saved prompts', keys: '/' },
  { id: 'scope-models', title: 'In the command palette, only models', keys: '#' },
  { id: 'scope-settings', title: 'In the command palette, only settings', keys: ',' },
  { id: 'list-models', title: 'In the command palette, every model, to switch', keys: 'model:' },
  { id: 'list-thinking', title: 'In the command palette, the thinking levels (or reasoning:)', keys: 'thinking:' },
  {
    id: 'argument',
    title: 'In the command palette, type into a command like Rename chat, or ask a model',
    keys: 'Tab',
  },
  {
    id: 'result-actions',
    title: 'In the command palette, what else you can do with a chat, model or prompt (or →)',
    keys: 'Command+Enter',
  },
]

/** Keys for the message ⌥↑ or ⌥↓ selected. Edit and regenerate only work where their buttons show. */
const MESSAGE_KEYS: ShortcutRow[] = [
  { id: 'copy', title: 'Copy it', keys: 'C' },
  { id: 'edit', title: 'Edit it (your last message)', keys: 'E' },
  { id: 'regenerate', title: 'Regenerate it (the last reply)', keys: 'R' },
  { id: 'paste', title: 'Paste it into the app you came from (a reply)', keys: 'P' },
  { id: 'open', title: 'Open its attachment, or list them', keys: 'O' },
  { id: 'bookmark', title: 'Bookmark it, or take its bookmark off', keys: 'B' },
  { id: 'deselect', title: 'Back to the composer', keys: 'Escape' },
]

/** Picking several chats in the expanded window's sidebar (11.8), as in Finder. */
const SIDEBAR_KEYS: ShortcutRow[] = [
  { id: 'pick', title: 'Pick a chat, or take it out', keys: 'Command+Click' },
  { id: 'run', title: 'Pick the chats down to this one', keys: 'Shift+Click' },
  { id: 'all', title: 'Pick every chat the sidebar shows', keys: 'Command+A' },
  { id: 'delete', title: 'Delete the chats picked, with Undo', keys: 'Command+Backspace' },
  { id: 'let-go', title: 'Let go of them', keys: 'Escape' },
]

/** Keys in the find bar (⌘F). */
const FIND_KEYS: ShortcutRow[] = [
  { id: 'next', title: 'Next match', keys: 'Enter' },
  { id: 'previous', title: 'Previous match', keys: 'Shift+Enter' },
  { id: 'next-g', title: 'Next match', keys: 'Command+G' },
  { id: 'previous-g', title: 'Previous match', keys: 'Shift+Command+G' },
  { id: 'close', title: 'Close the find bar', keys: 'Escape' },
]

/** ⌘K's "Keyboard shortcuts…" page: every shortcut, read from the command list and Settings. */
export function ShortcutsPage({ query, close }: { query: string; close: (then: () => void) => void }) {
  const settings = useStore((s) => s.settings)
  if (!settings) return null
  const groups = [
    { heading: 'Anywhere', rows: shortcutRows(GLOBAL_COMMANDS, settings.shortcuts), runs: true },
    { heading: 'In pockagent', rows: shortcutRows(COMMANDS, settings.windowShortcuts), runs: true },
    { heading: 'Selected message', rows: MESSAGE_KEYS, runs: false },
    { heading: 'Several chats in the sidebar', rows: SIDEBAR_KEYS, runs: false },
    { heading: 'Find in chat', rows: FIND_KEYS, runs: false },
    { heading: 'Typing', rows: TYPING_KEYS, runs: false },
  ]

  return (
    <>
      {groups.map(({ heading, rows, runs }) => {
        const shown = fuzzySort(rows, query, (r) => r.title)
        return (
          shown.length > 0 && (
            <CommandGroup key={heading} heading={heading}>
              {shown.map((row) => (
                // Picking a command runs it, if it applies right now.
                <CommandItem
                  key={row.id}
                  value={`${heading}:${row.id}`}
                  onSelect={() => close(() => runs && isCommandId(row.id) && runFromPalette(row.id))}
                >
                  <span className="flex-1">{row.title}</span>
                  <CommandShortcut>
                    {formatShortcut(row.keys)}
                    {row.to && `–${formatShortcut(row.to)}`}
                  </CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          )
        )
      })}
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
