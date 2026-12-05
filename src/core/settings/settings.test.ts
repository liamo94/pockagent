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

  it('renames v1 shortcut names and keeps defaults for the rest', () => {
    const settings = parseSettings({ shortcuts: { toggle: 'Command+Shift+Space' } })
    expect(settings.shortcuts).toEqual({ 'toggle-window': 'Command+Shift+Space', 'new-chat': 'Control+Alt+N' })
  })
})

describe('AppState', () => {
  it('keeps recent commands newest first, once each, and remembers them', () => {
    const path = join(tempDir(), 'state.json')
    const state = new AppState(path)
    state.addRecentCommand('new-chat')
    state.addRecentCommand('open-settings')
    expect(state.addRecentCommand('new-chat')).toEqual(['new-chat', 'open-settings'])
    for (let i = 0; i < 20; i++) state.addRecentCommand(`command-${i}`)
    expect(new AppState(path).recentCommands()).toHaveLength(10)
    expect(new AppState(path).recentCommands()[0]).toBe('command-19')
  })

  it('starts recent commands over when state.json has something else there', () => {
    const path = join(tempDir(), 'state.json')
    writeFileSync(path, JSON.stringify({ recentCommands: 'new-chat' }))
    expect(new AppState(path).recentCommands()).toEqual([])
    expect(new AppState(path).addRecentCommand('new-chat')).toEqual(['new-chat'])
  })
})

describe('SettingsStore', () => {
  it('saves patches', () => {
    const path = join(tempDir(), 'settings.json')
    new SettingsStore(path).update({ notifications: false })
    expect(new SettingsStore(path).settings.notifications).toBe(false)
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
