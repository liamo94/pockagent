import { describe, expect, it } from 'vitest'
import { COMMANDS } from './commands'
import { DEFAULT_SETTINGS, parseSettings } from './settings'
import { shortcutClash, toAccelerator } from './shortcuts'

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
  })
})

describe('shortcutClash', () => {
  it('refuses keys the app menu uses', () => {
    expect(shortcutClash('Command+C', 'new-chat', DEFAULT_SETTINGS)).toBe('Copy')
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
})
