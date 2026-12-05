import { describe, expect, it } from 'vitest'
import { COMMANDS } from './commands'
import { DEFAULT_SETTINGS, parseSettings } from './settings'
import {
  chatNumberPrefix,
  chatNumberShortcuts,
  commandForKeys,
  editsText,
  shortcutClash,
  shortcutRows,
  toAccelerator,
} from './shortcuts'

const press = (code: string, mods: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}) => ({
  code,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods,
})

describe('toAccelerator', () => {
  it('writes modifiers in one order, whatever order they were pressed in', () => {
    expect(toAccelerator(press('KeyE', { metaKey: true, shiftKey: true }))).toBe('Shift+Command+E')
    expect(toAccelerator(press('Space', { ctrlKey: true, altKey: true }))).toBe('Control+Alt+Space')
    expect(toAccelerator(press('Period', { metaKey: true }))).toBe('Command+.')
  })

  it('needs a modifier, apart from function keys', () => {
    expect(toAccelerator(press('KeyK'))).toBeNull()
    expect(toAccelerator(press('F5'))).toBe('F5')
    expect(toAccelerator(press('ShiftLeft', { shiftKey: true }))).toBeNull()
    // F the letter isn't a function key.
    expect(toAccelerator(press('KeyF'))).toBeNull()
  })

  it('needs ⌘ or ⌃ with a key that types, so ⇧ or ⌥ alone still type', () => {
    expect(toAccelerator(press('KeyA', { shiftKey: true }))).toBeNull()
    expect(toAccelerator(press('KeyE', { altKey: true }))).toBeNull()
    expect(toAccelerator(press('Enter', { shiftKey: true }))).toBeNull()
    expect(toAccelerator(press('Space', { altKey: true }))).toBeNull()
    expect(toAccelerator(press('KeyA', { shiftKey: true, metaKey: true }))).toBe('Shift+Command+A')
    expect(toAccelerator(press('Tab', { ctrlKey: true }))).toBe('Control+Tab')
    expect(toAccelerator(press('ArrowUp', { altKey: true }))).toBe('Alt+Up')
    expect(toAccelerator(press('F5', { shiftKey: true }))).toBe('Shift+F5')
  })
})

describe('commandForKeys', () => {
  const shortcuts = DEFAULT_SETTINGS.windowShortcuts
  const plain = { overlayOpen: false, repeat: false }

  it('finds the command with those keys', () => {
    expect(commandForKeys('Command+Backspace', shortcuts, plain)).toBe('delete-chat')
    expect(commandForKeys('Shift+Command+Y', shortcuts, plain)).toBeNull()
  })

  it('leaves keys to ⌘K or a menu while one is open, apart from ⌘K and ⌘/', () => {
    const overlay = { ...plain, overlayOpen: true }
    expect(commandForKeys('Command+Backspace', shortcuts, overlay)).toBeNull()
    expect(commandForKeys('Command+K', shortcuts, overlay)).toBe('open-palette')
    expect(commandForKeys('Command+/', shortcuts, overlay)).toBe('show-shortcuts')
  })

  it('only repeats a held key for commands that move through a list', () => {
    const held = { ...plain, repeat: true }
    expect(commandForKeys('Shift+Command+C', shortcuts, held)).toBeNull()
    expect(commandForKeys('Control+Tab', shortcuts, held)).toBe('cycle-chats')
    expect(commandForKeys('Alt+Up', shortcuts, held)).toBe('select-previous-message')
  })
})

describe('editsText', () => {
  it('knows the keys that move or delete in text', () => {
    expect(editsText('Command+Backspace')).toBe(true)
    expect(editsText('Alt+Left')).toBe(true)
    expect(editsText('Shift+Command+Down')).toBe(true)
    expect(editsText('Command+R')).toBe(false)
    expect(editsText('Control+Left')).toBe(false)
  })
})

describe('shortcutClash', () => {
  it('refuses keys the app menu uses', () => {
    expect(shortcutClash('Command+C', 'new-chat', DEFAULT_SETTINGS)).toBe('Copy')
    expect(shortcutClash('Shift+Command+R', 'new-chat', DEFAULT_SETTINGS)).toBe('Reload')
  })

  it('checks global and in-window shortcuts against each other', () => {
    expect(shortcutClash('Command+N', 'open-settings', DEFAULT_SETTINGS)).toBe('“New chat”')
    expect(shortcutClash('Control+Alt+N', 'open-settings', DEFAULT_SETTINGS)).toBe('“New chat”')
  })

  it('lets a command keep its own keys, in either kind, and allows none', () => {
    expect(shortcutClash('Command+N', 'new-chat', DEFAULT_SETTINGS)).toBeNull()
    expect(shortcutClash('', 'new-chat', DEFAULT_SETTINGS)).toBeNull()
  })
})

describe('default shortcuts', () => {
  it('are written the way toAccelerator writes them', () => {
    const order = ['Control', 'Alt', 'Shift', 'Command']
    for (const keys of [
      ...Object.values(DEFAULT_SETTINGS.shortcuts),
      ...Object.values(DEFAULT_SETTINGS.windowShortcuts),
    ]) {
      const modifiers = keys.split('+').slice(0, -1)
      expect(modifiers.map((m) => order.indexOf(m))).toEqual(modifiers.map((m) => order.indexOf(m)).sort())
      expect(modifiers.every((m) => order.includes(m))).toBe(true)
    }
  })

  it("don't clash with each other or the app menu", () => {
    for (const c of COMMANDS) {
      expect(shortcutClash(DEFAULT_SETTINGS.windowShortcuts[c.id] ?? '', c.id, DEFAULT_SETTINGS)).toBeNull()
      expect(shortcutClash(DEFAULT_SETTINGS.shortcuts[c.id] ?? '', c.id, DEFAULT_SETTINGS)).toBeNull()
    }
  })

  it('fill in for commands a saved settings file has no shortcut for', () => {
    const settings = parseSettings({ windowShortcuts: { 'new-chat': '' } })
    expect(settings.windowShortcuts['new-chat']).toBe('')
    expect(settings.windowShortcuts['open-palette']).toBe('Command+K')
  })

  it("give way to keys you'd already given another command", () => {
    // Saved before Regenerate had ⌘R as its default.
    const settings = parseSettings({ windowShortcuts: { 'export-chat': 'Command+R' } })
    expect(settings.windowShortcuts['export-chat']).toBe('Command+R')
    expect(settings.windowShortcuts['regenerate-reply']).toBe('')
    // Unless you set the default's own command too, or the keys belong to a command that's gone.
    expect(
      parseSettings({ windowShortcuts: { 'removed-command': 'Command+R' } }).windowShortcuts['regenerate-reply'],
    ).toBe('Command+R')
  })

  it('give way to keys you gave a command of the other kind, but not the same command', () => {
    // A global shortcut works in the window too, so a new in-window default can't take it back.
    expect(parseSettings({ shortcuts: { 'toggle-window': 'Command+R' } }).windowShortcuts['regenerate-reply']).toBe('')
    expect(parseSettings({ shortcuts: { 'new-chat': 'Command+N' } }).windowShortcuts['new-chat']).toBe('Command+N')
  })
})

describe('shortcutRows', () => {
  const windowRows = (shortcuts: Record<string, string>) => shortcutRows(COMMANDS, shortcuts)

  it('lists commands with a shortcut, and ⌘1 to ⌘9 as one row', () => {
    const rows = windowRows(DEFAULT_SETTINGS.windowShortcuts)
    expect(rows.map((r) => r.title)).toContain('Command palette')
    expect(rows.map((r) => r.title)).not.toContain('Rename chat…')
    expect(rows.filter((r) => r.id.startsWith('go-to-chat-'))).toEqual([
      { id: 'go-to-chat-1', title: 'Go to chat 1–9', keys: 'Command+1', to: 'Command+9' },
    ])
  })

  it('lists the chat shortcuts one by one once they stop following on', () => {
    const rows = windowRows({ ...DEFAULT_SETTINGS.windowShortcuts, 'go-to-chat-3': 'Alt+Command+3' })
    expect(rows.filter((r) => r.id.startsWith('go-to-chat-')).map((r) => r.keys)).toEqual([
      'Command+1',
      'Command+2',
      'Alt+Command+3',
      'Command+4',
      'Command+5',
      'Command+6',
      'Command+7',
      'Command+8',
      'Command+9',
    ])
    expect(windowRows({ ...DEFAULT_SETTINGS.windowShortcuts, 'go-to-chat-9': '' })).toHaveLength(rows.length - 1)
  })
})

describe('the nine "Go to chat" shortcuts', () => {
  it('share keys while they follow on from each other', () => {
    expect(chatNumberPrefix(DEFAULT_SETTINGS.windowShortcuts)).toBe('Command+')
    expect(chatNumberPrefix({ ...DEFAULT_SETTINGS.windowShortcuts, 'go-to-chat-3': 'Alt+Command+3' })).toBeNull()
    expect(chatNumberPrefix({ ...DEFAULT_SETTINGS.windowShortcuts, ...chatNumberShortcuts('') })).toBe('')
  })

  it('are all set from the keys pressed for chat 1', () => {
    const all = chatNumberShortcuts('Control+1')!
    expect(all['go-to-chat-1']).toBe('Control+1')
    expect(all['go-to-chat-9']).toBe('Control+9')
    expect(Object.values(chatNumberShortcuts('')!)).toEqual(Array(9).fill(''))
    expect(chatNumberShortcuts('Control+K')).toBeNull()
  })
})
