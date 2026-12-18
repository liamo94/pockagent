import { parseSettings, settingsToSave, withoutRetiredShortcuts, type Settings } from '@shared/settings'
import { readJson, writeJson } from '../lib/json-file'

/** Your preferences, saved as settings.json. The schema in shared/settings.ts fills in defaults. */
export class SettingsStore {
  /** What settings.json has: what you changed, with only your own shortcuts (settingsToSave). */
  private saved: Record<string, unknown>
  private current: Settings

  constructor(private path: string | null) {
    const raw: unknown = path ? readJson(path, {}) : {}
    this.saved = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
    // Before 12.7 Mangle was the only theme, and older versions saved every default, so a saved
    // "mangle" without `themePicked` wasn't a choice: drop it, so the new default reaches you.
    let dropped = false
    if (this.saved.theme === 'mangle' && this.saved.themePicked !== true) {
      delete this.saved.theme
      dropped = true
    }
    // Likewise ⌃⌥N, ⌃⌥A and ⌃⌥S, defaults no longer (Liam), until you've set a shortcut yourself:
    // after that, one of them is yours.
    const shortcuts = this.saved.shortcutsPicked === true ? null : withoutRetiredShortcuts(this.saved.shortcuts)
    if (shortcuts) {
      this.saved.shortcuts = shortcuts
      dropped = true
    }
    if (dropped && this.path) writeJson(this.path, this.saved)
    this.current = parseSettings(this.saved)
  }

  get settings(): Settings {
    return this.current
  }

  update(patch: Partial<Settings>): Settings {
    this.saved = settingsToSave(this.saved, patch)
    if (patch.theme) this.saved.themePicked = true
    if (patch.shortcuts) this.saved.shortcutsPicked = true
    this.current = parseSettings(this.saved)
    if (this.path) writeJson(this.path, this.saved)
    return this.current
  }
}
