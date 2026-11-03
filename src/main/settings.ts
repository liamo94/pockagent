import { join } from 'node:path'
import { app } from 'electron'
import type { ModelInfo, ProviderId, Settings } from '@shared/types'
import { readJson, writeJson } from './json-file'

export const DEFAULT_SETTINGS: Settings = {
  defaultModel: null,
  systemPrompt: '',
  appearance: 'system',
  theme: 'mangle',
  shortcuts: { toggle: 'Control+Alt+Space', newChat: 'Control+Alt+N' },
  notifications: true,
  launchAtLogin: false,
}

/** What's saved to disk: your settings plus things the app remembers for you. */
interface StoredState {
  settings: Settings
  /** Last fetched model lists, so the picker works instantly and offline. */
  models: Partial<Record<ProviderId, ModelInfo[]>>
  windowSizes: { compact: [number, number]; expanded: [number, number] }
  /** Set once you connect Claude Code: where it lives and who's signed in. */
  claudeCode: ClaudeCodeConnection | null
}

export interface ClaudeCodeConnection {
  path: string
  /** e.g. "Pro plan", shown in Settings. */
  account: string
}

const DEFAULT_STATE: StoredState = {
  settings: DEFAULT_SETTINGS,
  models: {},
  windowSizes: { compact: [440, 580], expanded: [980, 700] },
  claudeCode: null,
}

export class SettingsStore {
  private path = join(app.getPath('userData'), 'settings.json')
  private state: StoredState

  constructor() {
    const saved = readJson<Partial<StoredState>>(this.path, {})
    // Merge over defaults so settings added in later versions get their default values.
    this.state = {
      ...DEFAULT_STATE,
      ...saved,
      settings: {
        ...DEFAULT_SETTINGS,
        ...saved.settings,
        shortcuts: { ...DEFAULT_SETTINGS.shortcuts, ...saved.settings?.shortcuts },
      },
      windowSizes: { ...DEFAULT_STATE.windowSizes, ...saved.windowSizes },
    }
  }

  get settings(): Settings {
    return this.state.settings
  }

  updateSettings(patch: Partial<Settings>): Settings {
    this.state.settings = { ...this.state.settings, ...patch }
    this.save()
    return this.state.settings
  }

  models(providerId: ProviderId): ModelInfo[] {
    return this.state.models[providerId] ?? []
  }

  setModels(providerId: ProviderId, models: ModelInfo[] | null): void {
    if (models) this.state.models[providerId] = models
    else delete this.state.models[providerId]
    this.save()
  }

  get claudeCode(): ClaudeCodeConnection | null {
    return this.state.claudeCode
  }

  setClaudeCode(connection: ClaudeCodeConnection | null): void {
    this.state.claudeCode = connection
    this.save()
  }

  windowSize(mode: 'compact' | 'expanded'): [number, number] {
    return this.state.windowSizes[mode]
  }

  setWindowSize(mode: 'compact' | 'expanded', size: [number, number]): void {
    this.state.windowSizes[mode] = size
    this.save()
  }

  private save(): void {
    writeJson(this.path, this.state)
  }
}
