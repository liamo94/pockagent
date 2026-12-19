import { parseSettings, settingsToSave, type Settings } from '@shared/settings'
import { readJson, writeJson } from '../lib/json-file'

/** Your preferences, saved as settings.json. The schema in shared/settings.ts fills in defaults. */
export class SettingsStore {
  /** What settings.json has: what you changed, with only your own shortcuts (settingsToSave). */
  private saved: Record<string, unknown>
  private current: Settings

  constructor(private path: string | null) {
    const raw: unknown = path ? readJson(path, {}) : {}
    this.saved = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
    this.current = parseSettings(this.saved)
  }

  get settings(): Settings {
    return this.current
  }

  update(patch: Partial<Settings>): Settings {
    this.saved = settingsToSave(this.saved, patch)
    this.current = parseSettings(this.saved)
    if (this.path) writeJson(this.path, this.saved)
    return this.current
  }
}
