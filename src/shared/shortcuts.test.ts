import { describe, expect, it } from 'vitest'
import { COMMANDS } from './commands'
import { DEFAULT_SETTINGS, parseSettings } from './settings'
import {
  numberPrefix,
  numberShortcuts,
  numberedFamily,
  commandForKeys,
  editsText,
  shortcutClash,
  shortcutRows,
  toAccelerator,
  typesText,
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

  it('takes ⇧ or ⌥ alone with a key that types, which a global shortcut can use', () => {
    expect(toAccelerator(press('Space', { altKey: true }))).toBe('Alt+Space')
    expect(toAccelerator(press('KeyK', { altKey: true, shiftKey: true }))).toBe('Alt+Shift+K')
  })
})

describe('typesText', () => {
  it('is true for keys that type with only ⇧ or ⌥, so they stay keys for typing in the window', () => {
    expect(typesText('Shift+A')).toBe(true)
    expect(typesText('Alt+E')).toBe(true)
    expect(typesText('Shift+Enter')).toBe(true)
    expect(typesText('Alt+Space')).toBe(true)
    expect(typesText('Shift+Command+A')).toBe(false)
    expect(typesText('Control+Tab')).toBe(false)
    expect(typesText('Alt+Up')).toBe(false)
    expect(typesText('Shift+F5')).toBe(false)
  })
})

describe('commandForKeys', () => {
  const shortcuts = DEFAULT_SETTINGS.windowShortcuts
  const plain = { overlayOpen: false, repeat: false }

  it('finds the command with those keys', () => {
    expect(commandForKeys('Command+R', shortcuts, plain)).toBe('regenerate-reply')
    expect(commandForKeys('Command+Backspace', shortcuts, plain)).toBeNull()
    expect(commandForKeys('Shift+Command+Y', shortcuts, plain)).toBeNull()
  })

  it('leaves keys to ⌘K or a menu while one is open, apart from ⌘K and ⌘/', () => {
    const overlay = { ...plain, overlayOpen: true }
    expect(commandForKeys('Command+R', shortcuts, overlay)).toBeNull()
    expect(commandForKeys('Command+K', shortcuts, overlay)).toBe('open-palette')
    expect(commandForKeys('Command+/', shortcuts, overlay)).toBe('show-shortcuts')
  })

  it('only runs the answer’s commands in the compact answer view', () => {
    const quick = { ...plain, quickView: 'answer' as const }
    expect(commandForKeys('Command+Enter', shortcuts, quick)).toBe('paste-last-reply')
    expect(commandForKeys('Shift+Command+C', shortcuts, quick)).toBe('copy-last-reply')
    expect(commandForKeys('Command+K', shortcuts, quick)).toBeNull()
    expect(commandForKeys('Command+N', shortcuts, quick)).toBeNull()
  })

  it('only hides the compact answer view before it shows an answer', () => {
    // The last reply is the chat behind's until then, so ⌘↩ would paste that into your app.
    const asking = { ...plain, quickView: 'asking' as const }
    expect(commandForKeys('Command+Enter', shortcuts, asking)).toBeNull()
    expect(commandForKeys('Shift+Command+C', shortcuts, asking)).toBeNull()
    expect(commandForKeys('Command+W', shortcuts, asking)).toBe('hide-window')
  })

  it('only repeats a held key for commands that move through a list or move the window', () => {
    const held = { ...plain, repeat: true }
    expect(commandForKeys('Shift+Command+C', shortcuts, held)).toBeNull()
    expect(commandForKeys('Control+Tab', shortcuts, held)).toBe('cycle-chats')
    expect(commandForKeys('Alt+Up', shortcuts, held)).toBe('select-previous-message')
    expect(commandForKeys('Alt+Command+Down', shortcuts, held)).toBe('next-chat')
    expect(commandForKeys('Control+Command+Left', shortcuts, held)).toBe('move-window-left')
    // A held snap would race across the screens.
    expect(commandForKeys('Control+Shift+Command+Down', shortcuts, held)).toBeNull()
    expect(commandForKeys('Control+Shift+Command+Down', shortcuts, plain)).toBe('snap-window-down')
  })
})

describe('editsText', () => {
  it('knows the keys that move or delete in text', () => {
    expect(editsText('Command+Backspace')).toBe(true)
    expect(editsText('Alt+Left')).toBe(true)
    expect(editsText('Shift+Command+Down')).toBe(true)
    expect(editsText('Command+R')).toBe(false)
    expect(editsText('Control+Left')).toBe(false)
    // So ⌃⌘ and an arrow move the window while you type.
    expect(editsText('Control+Command+Left')).toBe(false)
    // Next and previous chat (11.6) work while you type.
    expect(editsText('Alt+Command+Down')).toBe(false)
    expect(editsText('Alt+Command+Up')).toBe(false)
  })
})

describe('shortcutClash', () => {
  it('refuses keys the app menu uses', () => {
    expect(shortcutClash('Command+C', 'new-chat', DEFAULT_SETTINGS)).toBe('Copy')
    expect(shortcutClash('Shift+Command+R', 'new-chat', DEFAULT_SETTINGS)).toBe('Reload')
  })

  it('checks global and in-window shortcuts against each other', () => {
    expect(shortcutClash('Command+N', 'open-settings', DEFAULT_SETTINGS)).toBe('“New chat”')
    expect(shortcutClash('Control+Alt+Q', 'open-settings', DEFAULT_SETTINGS)).toBe('“Quick answer”')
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

  it("drop in-window shortcuts that type, and ones for commands that can't have one there", () => {
    const settings = parseSettings({
      windowShortcuts: { 'export-chat': 'Alt+E', 'toggle-window': 'Command+J' },
      shortcuts: { 'toggle-window': 'Alt+Space' },
    })
    expect(settings.windowShortcuts['export-chat']).toBe('')
    expect(settings.windowShortcuts['toggle-window']).toBeUndefined()
    // A global shortcut can type: it takes the keys everywhere.
    expect(settings.shortcuts['toggle-window']).toBe('Alt+Space')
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
      { id: 'go-to-chat-1', title: 'Go to bookmarked chat 1–9', keys: 'Command+1', to: 'Command+9' },
    ])
    expect(rows.filter((r) => r.id.startsWith('starred-model-'))).toEqual([
      { id: 'starred-model-1', title: 'Starred model 1–9', keys: 'Alt+Command+1', to: 'Alt+Command+9' },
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
    expect(numberPrefix(DEFAULT_SETTINGS.windowShortcuts, 'go-to-chat')).toBe('Command+')
    expect(
      numberPrefix({ ...DEFAULT_SETTINGS.windowShortcuts, 'go-to-chat-3': 'Alt+Command+3' }, 'go-to-chat'),
    ).toBeNull()
    expect(
      numberPrefix({ ...DEFAULT_SETTINGS.windowShortcuts, ...numberShortcuts('', 'go-to-chat') }, 'go-to-chat'),
    ).toBe('')
    // ⌘F1 to ⌘F9 follow on too, but Settings couldn't set them from one row, so they're nine.
    const fKeys = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`go-to-chat-${n}`, `Command+F${n}`]))
    expect(numberPrefix(fKeys, 'go-to-chat')).toBeNull()
  })

  it('are all set from the keys pressed for chat 1', () => {
    const all = numberShortcuts('Control+1', 'go-to-chat')!
    expect(all['go-to-chat-1']).toBe('Control+1')
    expect(all['go-to-chat-9']).toBe('Control+9')
    expect(Object.values(numberShortcuts('', 'go-to-chat')!)).toEqual(Array(9).fill(''))
    expect(numberShortcuts('Control+K', 'go-to-chat')).toBeNull()
  })
})

describe('the nine "Starred model" shortcuts', () => {
  it('are set together, like the chats', () => {
    expect(numberPrefix(DEFAULT_SETTINGS.windowShortcuts, 'starred-model')).toBe('Alt+Command+')
    expect(numberShortcuts('Control+Alt+1', 'starred-model')!['starred-model-9']).toBe('Control+Alt+9')
  })

  it('know their set and number', () => {
    expect(numberedFamily('starred-model-4')).toEqual({ family: 'starred-model', n: 4 })
    expect(numberedFamily('go-to-chat-1')).toEqual({ family: 'go-to-chat', n: 1 })
    expect(numberedFamily('new-chat')).toBeNull()
  })
})

describe('starredModels in settings.json', () => {
  it('keeps the entries that read, nine at most', () => {
    const ref = (modelId: string) => ({ providerId: 'anthropic', modelId })
    const saved = [ref('a'), { providerId: 'anthropic' }, 'junk', ...Array.from({ length: 10 }, (_, i) => ref(`m${i}`))]
    const starred = parseSettings({ starredModels: saved }).starredModels
    expect(starred).toHaveLength(9)
    expect(starred[0]).toEqual(ref('a'))
    expect(starred[1]).toEqual(ref('m0'))
    expect(parseSettings({ starredModels: 'nope' }).starredModels).toEqual([])
  })
})
