import {
  CHAT_NUMBERS,
  COMMANDS,
  findCommand,
  NUMBERED_COMMANDS,
  type CommandDefinition,
  type NumberedFamily,
} from './commands'
import type { Settings } from './settings'

/**
 * Shortcuts are Electron accelerators, written one way: modifiers in the order Control, Alt,
 * Shift, Command, then the key ("Shift+Command+E"). Recording a shortcut and matching a key press
 * both go through toAccelerator, so a saved shortcut and the keys you press compare as strings.
 */

const NAMED_KEYS: Record<string, string> = {
  Space: 'Space',
  Enter: 'Enter',
  Backspace: 'Backspace',
  Tab: 'Tab',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
}

export interface KeyPress {
  code: string
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  metaKey: boolean
}

/** Turns a key press into an accelerator like "Control+Alt+Space", or null if it can't be a shortcut. */
export function toAccelerator(e: KeyPress): string | null {
  const key =
    NAMED_KEYS[e.code] ??
    (/^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : null) ??
    (/^Digit\d$/.test(e.code) ? e.code.slice(5) : null) ??
    (/^F\d{1,2}$/.test(e.code) ? e.code : null)
  if (!key) return null
  const modifiers = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Command'].filter(
    Boolean,
  )
  // A shortcut needs a modifier, apart from function keys.
  if (modifiers.length === 0 && !/^F\d/.test(key)) return null
  return [...modifiers, key].join('+')
}

/**
 * Keys that type in a text box: a character, Space, Enter or Tab with only ⇧ or ⌥, like ⇧A, ⌥E
 * (an accent) or ⇧↩ (a new line). Inside the window they stay yours for typing, so they can't be a
 * shortcut there. A global shortcut can use them (⌥Space): you set it up to take the keys everywhere.
 */
export function typesText(keys: string): boolean {
  const modifiers = keys.split('+')
  const key = modifiers.pop()!
  const types = !/^F\d/.test(key) && !['Backspace', 'Up', 'Down', 'Left', 'Right'].includes(key)
  return types && !modifiers.includes('Control') && !modifiers.includes('Command')
}

/**
 * Keys that move or delete in a text box: ⌫ or an arrow with ⌘, ⌥ or ⇧, like ⌘⌫ (delete to the
 * start of the line) or ⌥← (back a word). While a text box you're in has text, they go to it
 * rather than to a command. ⌥⌘↑ and ⌥⌘↓ don't: a text box does nothing more with them than with
 * ⌘↑ and ⌘↓, so they stay next and previous chat (11.6) while you type.
 */
export function editsText(keys: string): boolean {
  const modifiers = keys.split('+')
  const key = modifiers.pop()!
  if (keys === 'Alt+Command+Up' || keys === 'Alt+Command+Down') return false
  return ['Backspace', 'Left', 'Right', 'Up', 'Down'].includes(key) && !modifiers.includes('Control')
}

/** Commands whose keys still work while ⌘K, a dialog or a menu is open: ⌘K closes it, ⌘/ switches it. */
const OVERLAY_COMMANDS = ['open-palette', 'show-shortcuts']

/**
 * The commands whose keys work in the compact answer view once it shows an answer: the ones for
 * that answer. Everything else needs the chat on screen, so ⌘N or ⌘K there do nothing until you
 * open it as a chat. Before there's an answer, only hiding it works: the last reply is still the
 * chat behind the view's, and ⌘↩ would paste that one into your app.
 */
const QUICK_VIEW_COMMANDS = [
  'copy-last-reply',
  'copy-last-code-block',
  'paste-last-reply',
  'paste-last-reply-plain',
  'paste-last-code-block',
  'stop-reply',
  'hide-window',
]

/**
 * The command `keys` run inside the window, or null. While ⌘K, a dialog or a menu is open, the
 * keys belong to it, so ⌘R in ⌘K doesn't regenerate the reply behind it. A key held
 * down (`repeat`) only runs commands that move through a list, so holding ⌘⇧C copies once. In
 * the compact answer view (`quickView`), only the answer's own commands run, and only once it
 * shows one (`'answer'` rather than `'asking'`).
 */
export function commandForKeys(
  keys: string,
  shortcuts: Record<string, string>,
  { overlayOpen, repeat, quickView }: { overlayOpen: boolean; repeat: boolean; quickView?: 'asking' | 'answer' },
): string | null {
  const id = Object.keys(shortcuts).find((commandId) => shortcuts[commandId] === keys)
  if (!id || (overlayOpen && !OVERLAY_COMMANDS.includes(id))) return null
  if (quickView === 'answer' && !QUICK_VIEW_COMMANDS.includes(id)) return null
  if (quickView === 'asking' && id !== 'hide-window') return null
  if (repeat && !findCommand(id)?.repeats) return null
  return id
}

/** Keys the app menu uses inside the window (main/menu.ts), so no command can have them. */
export const RESERVED_SHORTCUTS: Record<string, string> = {
  // Develop menu. It's only there in development, but a shortcut shouldn't change between builds.
  'Shift+Command+R': 'Reload',
  'Alt+Command+I': 'Toggle Developer Tools',
  'Command+Q': 'Quit',
  'Command+Z': 'Undo',
  'Shift+Command+Z': 'Redo',
  'Command+X': 'Cut',
  'Command+C': 'Copy',
  'Command+V': 'Paste',
  'Alt+Shift+Command+V': 'Paste and Match Style',
  'Command+A': 'Select All',
}

/**
 * What already uses `keys`, if giving them to a command would clash, or null. A global shortcut
 * works inside the window too, so the two kinds are checked against each other. One command may
 * have the same keys as both.
 */
export function shortcutClash(
  keys: string,
  commandId: string,
  settings: Pick<Settings, 'shortcuts' | 'windowShortcuts'>,
): string | null {
  if (!keys) return null
  if (RESERVED_SHORTCUTS[keys]) return RESERVED_SHORTCUTS[keys]
  const taken = COMMANDS.find(
    (c) => c.id !== commandId && (settings.shortcuts[c.id] === keys || settings.windowShortcuts[c.id] === keys),
  )
  return taken ? `“${taken.title}”` : null
}

/** One line of the shortcut list: a command and its keys, or a range of keys like ⌘1 to ⌘9. */
export interface ShortcutRow {
  id: string
  title: string
  keys: string
  /** The last keys of a range, e.g. "Command+9". */
  to?: string
}

/**
 * The commands that have a shortcut, in list order, with their keys from `shortcuts`. Each set of
 * nine (NUMBERED_COMMANDS: "Go to chat", "Starred model") makes one row when their keys follow on
 * from each other (⌘1 to ⌘9).
 */
export function shortcutRows(commands: readonly CommandDefinition[], shortcuts: Record<string, string>): ShortcutRow[] {
  let rows = commands.flatMap((c) => (shortcuts[c.id] ? [{ id: c.id, title: c.title, keys: shortcuts[c.id]! }] : []))
  for (const family of NUMBERED_FAMILIES) {
    const prefix = numberPrefix(shortcuts, family)
    if (!prefix) continue
    const range: ShortcutRow = {
      id: numberedId(family, 1),
      title: numberedTitle(family),
      keys: `${prefix}1`,
      to: `${prefix}9`,
    }
    rows = rows.flatMap((row) => (row.id === range.id ? [range] : row.id.startsWith(`${family}-`) ? [] : [row]))
  }
  return rows
}

export const NUMBERED_FAMILIES = Object.keys(NUMBERED_COMMANDS) as NumberedFamily[]

/** The `n`th command of a set of nine, like "go-to-chat-3". */
export const numberedId = (family: NumberedFamily, n: number): string => `${family}-${n}`

/** A set of nine's name as one row: "Go to bookmarked chat 1–9". */
export const numberedTitle = (family: NumberedFamily): string => `${NUMBERED_COMMANDS[family]} 1–9`

/** The set of nine a command is in, with its number, or null. */
export function numberedFamily(commandId: string): { family: NumberedFamily; n: number } | null {
  const family = NUMBERED_FAMILIES.find((f) => new RegExp(`^${f}-[1-9]$`).test(commandId))
  return family ? { family, n: Number(commandId.slice(-1)) } : null
}

/**
 * What a set of nine's keys have in common when they follow on from each other: "Command+" for ⌘1
 * to ⌘9. '' when all nine are off, null when they don't follow on (one was changed in settings.json).
 */
export function numberPrefix(shortcuts: Record<string, string>, family: NumberedFamily): string | null {
  const keys = CHAT_NUMBERS.map((n) => shortcuts[numberedId(family, n)] ?? '')
  if (keys.every((k) => !k)) return ''
  const prefix = keys[0]!.slice(0, -1)
  return keys[0]!.endsWith('+1') && keys.every((k, i) => k === `${prefix}${i + 1}`) ? prefix : null
}

/**
 * Keys for all nine of a set from the keys pressed for the first: "Control+1" gives ⌃1 to ⌃9, and ''
 * turns them all off. Null unless the keys end in 1, so Settings can show them as one row.
 */
export function numberShortcuts(keys: string, family: NumberedFamily): Record<string, string> | null {
  if (keys && !keys.endsWith('+1')) return null
  const prefix = keys.slice(0, -1)
  return Object.fromEntries(CHAT_NUMBERS.map((n) => [numberedId(family, n), keys && `${prefix}${n}`]))
}
