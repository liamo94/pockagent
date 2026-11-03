import { DEFAULT_SETTINGS, parseSettings, type Settings } from '@shared/settings'
import { readJson, writeJson } from '../lib/json-file'

/** Your preferences, saved as settings.json. The schema in shared/settings.ts fills in defaults. */
export class SettingsStore {
  private current: Settings

  constructor(private path: string | null) {
    this.current = path ? parseSettings(readJson(path, {})) : DEFAULT_SETTINGS
  }

  get settings(): Settings {
    return this.current
  }

  update(patch: Partial<Settings>): Settings {
    this.current = parseSettings({ ...this.current, ...patch })
    if (this.path) writeJson(this.path, this.current)
    return this.current
  }
}
