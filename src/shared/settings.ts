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

type ShortcutKind = 'shortcuts' | 'windowShortcuts'
const DEFAULTS: Record<ShortcutKind, Record<string, string>> = {
  shortcuts: DEFAULT_SHORTCUTS,
  windowShortcuts: DEFAULT_WINDOW_SHORTCUTS,
}

/**
 * Saved shortcuts of both kinds over the defaults. A default for a command you haven't set, whose
 * keys you've given another command (a default added in a later version, say), is left off rather
 * than taking the keys back. Both kinds count, since a global shortcut works in the window too.
 */
function withDefaults(
  saved: Record<ShortcutKind, Record<string, string>>,
): Record<ShortcutKind, Record<string, string>> {
  // Which commands have each keys, of the ones that still exist.
  const owners = new Map<string, string[]>()
  for (const record of [saved.shortcuts, saved.windowShortcuts]) {
    for (const [id, keys] of Object.entries(record)) {
      if (keys && findCommand(id)) owners.set(keys, [...(owners.get(keys) ?? []), id])
    }
  }
  const fill = (kind: ShortcutKind): Record<string, string> => {
    const kept = Object.entries(DEFAULTS[kind]).map(([id, keys]) => {
      const takenByAnother = (owners.get(keys) ?? []).some((owner) => owner !== id)
      return [id, id in saved[kind] || !takenByAnother ? keys : '']
    })
    return { ...Object.fromEntries(kept), ...saved[kind] }
  }
  return { shortcuts: fill('shortcuts'), windowShortcuts: fill('windowShortcuts') }
}

/** The shortcuts saved in settings.json, before defaults are filled in. */
const savedShortcuts = z.record(z.string(), z.string())

const renameLegacy = (saved: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(saved).map(([id, keys]) => [LEGACY_SHORTCUT_IDS[id] ?? id, keys]))

const modelRef = z.object({
  providerId: z.custom<ProviderId>((value) => typeof value === 'string'),
  modelId: z.string(),
})

export const settingsSchema = z
  .object({
    defaultModel: modelRef.nullable().default(null).catch(null),
    /** "Custom instructions": sent as the system prompt in every chat. */
    systemPrompt: z.string().default('').catch(''),
    appearance: z.enum(['system', 'light', 'dark']).default('system').catch('system'),
    theme: z.string().default('mangle').catch('mangle'),
    /** Global shortcuts per command ID. withDefaults fills in the rest below. */
    shortcuts: savedShortcuts.transform(renameLegacy).default({}).catch({}),
    /** Shortcuts inside the window per command ID. */
    windowShortcuts: savedShortcuts.default({}).catch({}),
    notifications: z.boolean().default(true).catch(true),
    launchAtLogin: z.boolean().default(false).catch(false),
    /** Where "Open chat in editor" opens chats (shared/editors.ts). */
    editor: z.enum(EDITOR_IDS).default('default').catch('default'),
  })
  // The two kinds of shortcut are filled in together, so each can see what the other has taken.
  .transform((settings) => ({ ...settings, ...withDefaults(settings) }))

export type Settings = z.output<typeof settingsSchema>
export type Appearance = Settings['appearance']

/** Reads settings from anything (a parsed file, a patch merged over the current settings). */
export function parseSettings(raw: unknown): Settings {
  return settingsSchema.parse(raw && typeof raw === 'object' ? raw : {})
}

export const DEFAULT_SETTINGS: Settings = parseSettings({})
