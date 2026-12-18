import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, parseSettings } from '@shared/settings'
import { AppState, splitLegacySettings } from './app-state'
import { SettingsStore } from './settings-store'

const tempDir = (): string => mkdtempSync(join(tmpdir(), 'pockagent-test-'))

describe('settings schema', () => {
  it('fills in defaults and keeps good values when one is bad', () => {
    const settings = parseSettings({ systemPrompt: 'Be brief.', appearance: 'purple', unknown: 1 })
    expect(settings.systemPrompt).toBe('Be brief.')
    expect(settings.appearance).toBe('system')
    expect(settings).not.toHaveProperty('unknown')
    expect(parseSettings('nonsense')).toEqual(DEFAULT_SETTINGS)
  })

  it('keeps a spending limit only when it makes sense', () => {
    expect(parseSettings({}).spendingLimit).toBeNull()
    expect(parseSettings({ spendingLimit: { amount: 10, per: 'month' } }).spendingLimit).toEqual({
      amount: 10,
      per: 'month',
    })
    expect(parseSettings({ spendingLimit: { amount: -1, per: 'day' } }).spendingLimit).toBeNull()
    expect(parseSettings({ spendingLimit: { amount: 5, per: 'week' } }).spendingLimit).toBeNull()
  })

  it('renames v1 shortcut names and keeps defaults for the rest', () => {
    const settings = parseSettings({ shortcuts: { toggle: 'Command+Shift+Space' } })
    expect(settings.shortcuts).toEqual({
      'toggle-window': 'Command+Shift+Space',
      'focus-window': 'Control+Alt+F',
      'act-on-selection': '',
      'ask-about-screenshot': '',
      'new-chat': '',
      'quick-answer': 'Control+Alt+Q',
    })
  })
})

describe('AppState', () => {
  it('remembers what you pick in ⌘K, and how much', () => {
    const path = join(tempDir(), 'state.json')
    const state = new AppState(path, () => 1000)
    state.addPick('command:new-chat')
    const picks = state.addPick('command:new-chat')
    expect(picks['command:new-chat']!.score).toBeCloseTo(2)
    expect(new AppState(path).picks()).toEqual(picks)
  })

  it('remembers the folders ! commands may run in', () => {
    const path = join(tempDir(), 'state.json')
    expect(new AppState(path).commandFolders()).toEqual([])
    new AppState(path).allowCommands('/dev/a')
    new AppState(path).allowCommands('/dev/b')
    new AppState(path).allowCommands('/dev/a')
    expect(new AppState(path).commandFolders()).toEqual(['/dev/b', '/dev/a'])
    expect(new AppState(path).allowCommands('/dev/b', false)).toEqual(['/dev/a'])
    writeFileSync(path, JSON.stringify({ commandFolders: ['/x', 3] }))
    expect(new AppState(path).commandFolders()).toEqual(['/x'])
  })

  it('remembers whether the window is pinned', () => {
    const path = join(tempDir(), 'state.json')
    expect(new AppState(path).pinned()).toBe(false)
    new AppState(path).setPinned(true)
    expect(new AppState(path).pinned()).toBe(true)
    new AppState(path).setPinned(false)
    expect(new AppState(path).pinned()).toBe(false)
  })

  it('remembers the last spending warning', () => {
    const path = join(tempDir(), 'state.json')
    expect(new AppState(path).spendingWarned()).toBeNull()
    new AppState(path).setSpendingWarned({ key: 'month:10:2026-12', level: 'near' })
    expect(new AppState(path).spendingWarned()).toEqual({ key: 'month:10:2026-12', level: 'near' })
    // A key's own limit (8.16a) keeps its own.
    expect(new AppState(path).spendingWarned('anthropic~work')).toBeNull()
    new AppState(path).setSpendingWarned({ key: 'day:1:2026-12-06', level: 'over' }, 'anthropic~work')
    expect(new AppState(path).spendingWarned('anthropic~work')).toEqual({ key: 'day:1:2026-12-06', level: 'over' })
    expect(new AppState(path).spendingWarned()).toEqual({ key: 'month:10:2026-12', level: 'near' })
  })

  it('starts picks from the recent commands older versions kept, and over when they make no sense', () => {
    const path = join(tempDir(), 'state.json')
    writeFileSync(path, JSON.stringify({ recentCommands: ['new-chat', 'open-settings'] }))
    const picks = new AppState(path, () => 5).picks()
    expect(Object.keys(picks)).toEqual(['command:new-chat', 'command:open-settings'])
    expect(picks['command:new-chat']!.score).toBeGreaterThan(picks['command:open-settings']!.score)
    writeFileSync(path, JSON.stringify({ recentCommands: 'new-chat', picks: { x: { score: 'a' } } }))
    expect(new AppState(path).picks()).toEqual({})
  })
})

describe('SettingsStore', () => {
  it('drops the theme older versions saved as a default, but keeps one you picked (12.7)', () => {
    const path = join(tempDir(), 'settings.json')
    writeFileSync(path, JSON.stringify({ theme: 'mangle', notifications: false }))
    expect(new SettingsStore(path).settings.theme).toBe('pockagent')
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ notifications: false })

    new SettingsStore(path).update({ theme: 'mangle' })
    expect(new SettingsStore(path).settings.theme).toBe('mangle')
    expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ theme: 'mangle', themePicked: true })
  })

  const saved = (path: string): Record<string, unknown> => JSON.parse(readFileSync(path, 'utf8'))

  it('drops ⌃⌥N, ⌃⌥A and ⌃⌥S older versions saved as defaults, but keeps them once you set one', () => {
    const path = join(tempDir(), 'settings.json')
    // v1's names, and the IDs that versions before saving only your own wrote every default under.
    writeFileSync(
      path,
      JSON.stringify({
        shortcuts: { toggle: 'Control+Alt+Space', newChat: 'Control+Alt+N', 'act-on-selection': 'Control+Alt+A' },
      }),
    )
    const store = new SettingsStore(path)
    expect(store.settings.shortcuts['new-chat']).toBe('')
    expect(store.settings.shortcuts['act-on-selection']).toBe('')
    expect(store.settings.shortcuts['toggle-window']).toBe('Control+Alt+Space')
    expect(saved(path)).toEqual({ shortcuts: { toggle: 'Control+Alt+Space' } })

    store.update({ shortcuts: { ...store.settings.shortcuts, 'new-chat': 'Control+Alt+N' } })
    expect(new SettingsStore(path).settings.shortcuts['new-chat']).toBe('Control+Alt+N')
  })

  it('saves patches', () => {
    const path = join(tempDir(), 'settings.json')
    new SettingsStore(path).update({ notifications: false })
    expect(new SettingsStore(path).settings.notifications).toBe(false)
  })

  it('saves only the shortcuts you set, not the defaults around them', () => {
    const path = join(tempDir(), 'settings.json')
    const store = new SettingsStore(path)
    store.update({ windowShortcuts: { ...store.settings.windowShortcuts, 'export-chat': 'Shift+Command+S' } })
    expect(saved(path).windowShortcuts).toEqual({ 'export-chat': 'Shift+Command+S' })
    // Cleared stays cleared; set back to the default, it's the default again.
    store.update({ windowShortcuts: { ...store.settings.windowShortcuts, 'regenerate-reply': '' } })
    store.update({ windowShortcuts: { ...store.settings.windowShortcuts, 'export-chat': '' } })
    expect(saved(path).windowShortcuts).toEqual({ 'export-chat': '', 'regenerate-reply': '' })
    store.update({ windowShortcuts: { ...store.settings.windowShortcuts, 'regenerate-reply': 'Command+R' } })
    expect(saved(path).windowShortcuts).toEqual({ 'export-chat': '' })
  })

  it('gives a default that was left off its keys back once they are free', () => {
    const path = join(tempDir(), 'settings.json')
    // Saved before Regenerate had ⌘R as its default.
    writeFileSync(path, JSON.stringify({ windowShortcuts: { 'export-chat': 'Command+R' } }))
    const store = new SettingsStore(path)
    expect(store.settings.windowShortcuts['regenerate-reply']).toBe('')
    store.update({ notifications: false })
    store.update({ windowShortcuts: { ...store.settings.windowShortcuts, 'export-chat': 'Shift+Command+S' } })
    expect(new SettingsStore(path).settings.windowShortcuts['regenerate-reply']).toBe('Command+R')
  })

  it('stops saving the defaults that older versions wrote out', () => {
    const path = join(tempDir(), 'settings.json')
    writeFileSync(path, JSON.stringify({ windowShortcuts: { 'new-chat': 'Command+N', 'export-chat': 'Command+E' } }))
    const store = new SettingsStore(path)
    store.update({ windowShortcuts: { ...store.settings.windowShortcuts, 'find-in-chat': 'Shift+Command+F' } })
    expect(saved(path).windowShortcuts).toEqual({ 'export-chat': 'Command+E', 'find-in-chat': 'Shift+Command+F' })
  })
})

describe('splitLegacySettings', () => {
  it('splits the v1 file into settings and state', () => {
    const dir = tempDir()
    const settingsPath = join(dir, 'settings.json')
    const statePath = join(dir, 'state.json')
    writeFileSync(
      settingsPath,
      JSON.stringify({
        settings: { systemPrompt: 'Hi', shortcuts: { toggle: 'A', newChat: 'B' } },
        models: { anthropic: [{ providerId: 'anthropic', modelId: 'claude-x', name: 'X' }] },
        windowSizes: { compact: [500, 600] },
        claudeCode: { path: '/bin/claude', account: 'Pro plan' },
      }),
    )
    splitLegacySettings(settingsPath, statePath)

    expect(JSON.parse(readFileSync(settingsPath, 'utf8')).systemPrompt).toBe('Hi')
    const state = new AppState(statePath)
    expect(state.models('anthropic')).toHaveLength(1)
    expect(state.windowSize('compact')).toEqual([500, 600])
    expect(state.windowSize('expanded')).toEqual([980, 700])
    expect(state.connection('claude-code')).toEqual({ path: '/bin/claude', account: 'Pro plan' })
    expect(new SettingsStore(settingsPath).settings.shortcuts['new-chat']).toBe('B')

    // A second launch leaves both files alone.
    splitLegacySettings(settingsPath, statePath)
    expect(new SettingsStore(settingsPath).settings.systemPrompt).toBe('Hi')
  })
})
