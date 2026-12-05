import { z } from 'zod'
import { defaultShortcuts, findCommand } from './commands'
import { EDITOR_IDS } from './editors'
import type { ProviderId } from './types'

/**
 * Your preferences, as a zod schema. Every field has a default and falls back to it on its own,
 * so a setting added in a later version, or one bad value in settings.json, never resets the rest.
 * Adding a setting means adding one line here; the Settings type follows.
 */

/** Global shortcuts per command ID (shared/commands.ts). An empty string turns one off. */
export const DEFAULT_SHORTCUTS = defaultShortcuts('globalShortcut')
/** Shortcuts inside the window per command ID. An empty string turns one off. */
export const DEFAULT_WINDOW_SHORTCUTS = defaultShortcuts('shortcut')

/** v1 saved shortcuts under these names. */
const LEGACY_SHORTCUT_IDS: Record<string, string> = { toggle: 'toggle-window', newChat: 'new-chat' }

/**
 * Saved shortcuts over the defaults. A default for a command you haven't set, whose keys you've
 * given another command (a default added in a later version, say), is left off rather than taking
 * the keys back.
 */
function withDefaults(saved: Record<string, string>, defaults: Record<string, string>): Record<string, string> {
  const taken = new Set(Object.entries(saved).flatMap(([id, keys]) => (keys && findCommand(id) ? [keys] : [])))
  const kept = Object.fromEntries(
    Object.entries(defaults).map(([id, keys]) => [id, id in saved || !taken.has(keys) ? keys : '']),
  )
  return { ...kept, ...saved }
}

const shortcuts = z.record(z.string(), z.string()).transform((saved) => {
  const renamed = Object.fromEntries(Object.entries(saved).map(([id, keys]) => [LEGACY_SHORTCUT_IDS[id] ?? id, keys]))
  return withDefaults(renamed, DEFAULT_SHORTCUTS)
})

const windowShortcuts = z
  .record(z.string(), z.string())
  .transform((saved) => withDefaults(saved, DEFAULT_WINDOW_SHORTCUTS))

const modelRef = z.object({
  providerId: z.custom<ProviderId>((value) => typeof value === 'string'),
  modelId: z.string(),
})

export const settingsSchema = z.object({
  defaultModel: modelRef.nullable().default(null).catch(null),
  /** "Custom instructions": sent as the system prompt in every chat. */
  systemPrompt: z.string().default('').catch(''),
  appearance: z.enum(['system', 'light', 'dark']).default('system').catch('system'),
  theme: z.string().default('mangle').catch('mangle'),
  shortcuts: shortcuts.default(DEFAULT_SHORTCUTS).catch(DEFAULT_SHORTCUTS),
  windowShortcuts: windowShortcuts.default(DEFAULT_WINDOW_SHORTCUTS).catch(DEFAULT_WINDOW_SHORTCUTS),
  notifications: z.boolean().default(true).catch(true),
  launchAtLogin: z.boolean().default(false).catch(false),
  /** Where "Open chat in editor" opens chats (shared/editors.ts). */
  editor: z.enum(EDITOR_IDS).default('default').catch('default'),
})

export type Settings = z.output<typeof settingsSchema>
export type Appearance = Settings['appearance']

/** Reads settings from anything (a parsed file, a patch merged over the current settings). */
export function parseSettings(raw: unknown): Settings {
  return settingsSchema.parse(raw && typeof raw === 'object' ? raw : {})
}

export const DEFAULT_SETTINGS: Settings = parseSettings({})
