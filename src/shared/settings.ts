import { z } from 'zod'
import type { ProviderId } from './types'

/**
 * Your preferences, as a zod schema. Every field has a default and falls back to it on its own,
 * so a setting added in a later version, or one bad value in settings.json, never resets the rest.
 * Adding a setting means adding one line here; the Settings type follows.
 */

/** Global shortcuts per command ID (see core/commands). An empty string turns one off. */
export const DEFAULT_SHORTCUTS: Record<string, string> = {
  'toggle-window': 'Control+Alt+Space',
  'new-chat': 'Control+Alt+N',
}

/** v1 saved shortcuts under these names. */
const LEGACY_SHORTCUT_IDS: Record<string, string> = { toggle: 'toggle-window', newChat: 'new-chat' }

const shortcuts = z.record(z.string(), z.string()).transform((saved) => {
  const renamed = Object.fromEntries(Object.entries(saved).map(([id, keys]) => [LEGACY_SHORTCUT_IDS[id] ?? id, keys]))
  return { ...DEFAULT_SHORTCUTS, ...renamed }
})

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
  notifications: z.boolean().default(true).catch(true),
  launchAtLogin: z.boolean().default(false).catch(false),
})

export type Settings = z.output<typeof settingsSchema>
export type Appearance = Settings['appearance']

/** Reads settings from anything (a parsed file, a patch merged over the current settings). */
export function parseSettings(raw: unknown): Settings {
  return settingsSchema.parse(raw && typeof raw === 'object' ? raw : {})
}

export const DEFAULT_SETTINGS: Settings = parseSettings({})
