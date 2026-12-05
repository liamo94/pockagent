import { CHAT_NUMBERS, COMMANDS, type CommandDefinition } from './commands'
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
  if (modifiers.length === 0 && !key.startsWith('F')) return null
  return [...modifiers, key].join('+')
}

/**
 * Keys that move or delete in a text box: ⌫ or an arrow with ⌘, ⌥ or ⇧, like ⌘⌫ (delete to the
 * start of the line) or ⌥← (back a word). While a text box you're in has text, they go to it
 * rather than to a command.
 */
export function editsText(keys: string): boolean {
  const modifiers = keys.split('+')
  const key = modifiers.pop()!
  return ['Backspace', 'Left', 'Right', 'Up', 'Down'].includes(key) && !modifiers.includes('Control')
}

/** Keys the app menu uses inside the window (main/menu.ts), so no command can have them. */
export const RESERVED_SHORTCUTS: Record<string, string> = {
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
 * The commands that have a shortcut, in list order, with their keys from `shortcuts`. The nine "Go
 * to chat" commands make one row when their keys follow on from each other (⌘1 to ⌘9).
 */
export function shortcutRows(commands: readonly CommandDefinition[], shortcuts: Record<string, string>): ShortcutRow[] {
  const rows = commands.flatMap((c) => (shortcuts[c.id] ? [{ id: c.id, title: c.title, keys: shortcuts[c.id]! }] : []))
  const chatKeys = CHAT_NUMBERS.map((n) => shortcuts[`go-to-chat-${n}`] ?? '')
  const prefix = chatKeys[0]!.slice(0, -1)
  if (!prefix || !chatKeys.every((keys, i) => keys === `${prefix}${i + 1}`)) return rows
  const range: ShortcutRow = { id: 'go-to-chat-1', title: 'Go to chat 1–9', keys: chatKeys[0]!, to: chatKeys.at(-1) }
  return rows.flatMap((row) => (row.id === range.id ? [range] : row.id.startsWith('go-to-chat-') ? [] : [row]))
}
