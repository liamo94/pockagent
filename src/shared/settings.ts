import { z } from 'zod'
import { defaultShortcuts, findCommand } from './commands'
import { CLIPBOARD_CHIP_IDS } from './clipboard-chip'
import { EDITOR_IDS } from './editors'
import { TERMINAL_IDS } from './terminals'
import { mcpServerSchema } from './mcp'
import { REASONING_LEVELS } from './reasoning'
import { TOOL_GROUP_IDS } from './model-tools'
import { HAND_OFF_CAPS } from './hand-offs'
import { OPENAI_VOICES } from './speech'
import { TRANSCRIBER_IDS } from './dictation'
import { typesText } from './shortcuts'
import { ACCENT_PATTERN, type Accent } from './accent'
import { customThemesSchema, isBuiltIn } from './custom-themes'
import { DEFAULT_SNOOZE_TIMES, MAX_SNOOZE_TIMES, SNOOZE_NAME_MAX, SNOOZE_WHEN_MAX } from './snooze'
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

const spendingLimit = z.object({ amount: z.number().positive(), per: z.enum(['day', 'month']) })

const renameLegacy = (saved: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(saved).map(([id, keys]) => [LEGACY_SHORTCUT_IDS[id] ?? id, keys]))

/**
 * Only what can be a shortcut inside the window: nothing for a command Settings doesn't offer one
 * for there (inWindow: false) or one that's gone (like the 100 pt nudge, whose keys would otherwise
 * do nothing), and keys that type (⇧A), which older versions let you record, off.
 */
const forTheWindow = (saved: Record<string, string>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(saved)
      .filter(([id]) => {
        const command = findCommand(id)
        return !!command && command.inWindow !== false
      })
      .map(([id, keys]) => [id, keys && typesText(keys) ? '' : keys]),
  )

/** Your own shortcuts of each kind, from settings.json. withDefaults fills in the rest. */
const OWN_SHORTCUTS = {
  shortcuts: savedShortcuts.transform(renameLegacy).default({}).catch({}),
  windowShortcuts: savedShortcuts.transform(forTheWindow).default({}).catch({}),
}

const modelRef = z.object({
  providerId: z.custom<ProviderId>((value) => typeof value === 'string'),
  modelId: z.string(),
})

/** How long Anthropic's prompt cache keeps a chat: 5 minutes, or an hour at a higher write price. */
export const CACHE_TTLS = ['5m', '1h'] as const
export type CacheTtl = (typeof CACHE_TTLS)[number]
export const CACHE_TTL_NAMES: Record<CacheTtl, string> = { '5m': '5 minutes', '1h': '1 hour' }

/** How long chats are kept after their last message (7.3), then erased for good. */
export const KEEP_CHATS = ['forever', '30d', '90d', '1y'] as const
export type KeepChats = (typeof KEEP_CHATS)[number]
export const KEEP_CHATS_NAMES: Record<KeepChats, string> = {
  forever: 'Forever',
  '30d': '30 days',
  '90d': '90 days',
  '1y': '1 year',
}
const DAY = 24 * 60 * 60 * 1000
/** How long a chat is kept after its last message, or null for forever. */
export const keepChatsFor = (keep: KeepChats): number | null =>
  ({ forever: null, '30d': 30 * DAY, '90d': 90 * DAY, '1y': 365 * DAY })[keep]

/** How long a chat goes without a message before it's archived by itself (11.13). */
export const ARCHIVE_CHATS = ['never', '1d', '3d', '7d'] as const
export type ArchiveChats = (typeof ARCHIVE_CHATS)[number]
export const ARCHIVE_CHATS_NAMES: Record<ArchiveChats, string> = {
  never: 'Never',
  '1d': 'After 1 day',
  '3d': 'After 3 days',
  '7d': 'After 7 days',
}
/** How long a chat goes without a message before it's archived, or null for never. */
export const archiveChatsAfter = (archive: ArchiveChats): number | null =>
  ({ never: null, '1d': DAY, '3d': 3 * DAY, '7d': 7 * DAY })[archive]

/**
 * The mode a chat on Default works in, in its folder, by Claude Code (Liam's list): as Claude Code's
 * own setting says (its `defaultMode`), Ask (edits and commands ask), Edits (edits go, commands
 * ask), or Full access (nothing asks but what only you can answer). The chip's other modes, picked
 * for one chat, are `HarnessMode`; Plan isn't one here, as Go ahead on a plan goes back to Default.
 */
export const HARNESS_EDITS = ['claude-code', 'ask', 'allow', 'full'] as const
export type HarnessEdits = (typeof HARNESS_EDITS)[number]
export const HARNESS_EDITS_NAMES: Record<HarnessEdits, string> = {
  'claude-code': 'As in Claude Code',
  ask: 'Ask',
  allow: 'Edits',
  full: 'Full access',
}
/** The same for Codex, which has no setting of its own that pockagent reads. */
export const CODEX_EDITS = ['ask', 'allow', 'full'] as const
export type CodexEdits = (typeof CODEX_EDITS)[number]

export const settingsSchema = z
  .object({
    defaultModel: modelRef.nullable().default(null).catch(null),
    /** How hard a new chat's model thinks first (shared/reasoning.ts). Each chat then keeps its own. */
    newChatThinking: z.enum(REASONING_LEVELS).default('provider-default').catch('provider-default'),
    /** How long Anthropic keeps a chat in its prompt cache (core/ai/prompt-caching.ts). */
    cacheTtl: z.enum(CACHE_TTLS).default('1h').catch('1h'),
    /** The persona new chats start with (shared/personas.ts), or null for none. */
    newChatPersona: z.string().nullable().default(null).catch(null),
    /** The model quick answers and ⌃⌥A use, or null for the same as new chats. */
    quickModel: modelRef.nullable().default(null).catch(null),
    /** Models starred in the pickers, in the order starred: ⌥⌘1 to ⌥⌘9 switch to them (Liam). */
    // Entry by entry, so one that doesn't read (settings.json edited by hand) loses only itself.
    starredModels: z
      .array(z.unknown())
      .transform((list) => list.flatMap((entry) => modelRef.safeParse(entry).data ?? []).slice(0, 9))
      .default([])
      .catch([]),
    /** How hard quick answers think, or null for the same as new chats. Off keeps them quick. */
    quickThinking: z.enum(REASONING_LEVELS).nullable().default('none').catch('none'),
    /**
     * The models listed for a provider with more than a picker can show (OpenRouter), by ID. A
     * provider missing here lists its short list (ApiKeyProvider.shortList).
     */
    shownModels: z.record(z.string(), z.array(z.string())).default({}).catch({}),
    /** "Custom instructions": sent as the system prompt in every chat. */
    systemPrompt: z.string().default('').catch(''),
    appearance: z.enum(['system', 'light', 'dark']).default('system').catch('system'),
    /** The language "Translate" turns selected text into (shared/selection-actions.ts). */
    translateTo: z.string().trim().min(1).default('English').catch('English'),
    /** The colours (12.7): one of shared/themes.ts, or the id of one of `customThemes`. */
    theme: z.string().default('pockagent').catch('pockagent'),
    /** Your own themes (shared/custom-themes.ts), after the built-in ones. */
    customThemes: customThemesSchema.default([]).catch([]),
    /** The accent colour on top of the theme (shared/accent.ts): the theme's own, the Mac's, or any. */
    accent: z
      .string()
      .regex(ACCENT_PATTERN)
      .transform((a) => a.toLowerCase() as Accent)
      .default('theme')
      .catch('theme'),
    /**
     * Where the window opens from a hotkey (12.17): at the cursor, where you left it, centred on
     * the screen you're on, or under the menu bar icon. Clicking the icon always opens under it.
     */
    windowOpens: z.enum(['cursor', 'last', 'centre', 'tray']).default('cursor').catch('cursor'),
    /**
     * What clicking into another app does to the small window and to the expanded one, each its own
     * (Liam's list): stay on top, so you can use Finder and drag from it; go behind other windows,
     * as a normal window does; or hide, like Spotlight. Behind or hidden, a drag brings it back to
     * drop on. Pinning keeps it on top whatever these say; the answer view always hides.
     */
    clickAwaySmall: z.enum(['keep', 'behind', 'hide']).default('keep').catch('keep'),
    clickAwayExpanded: z.enum(['keep', 'behind', 'hide']).default('keep').catch('keep'),
    /** Every text size, in % of the usual (12.18): ⌘+, ⌘− and ⌘0, and Settings → Appearance. */
    textSize: z.number().int().min(90).max(140).default(100).catch(100),
    /** The font messages and the composer are set in (12.18). The UI stays SF Pro; code stays SF Mono. */
    messageFont: z.enum(['system', 'rounded', 'serif']).default('system').catch('system'),
    /** Comfortable, or Compact: tighter rows in the sidebar, Settings and ⌘K, and between messages (12.18). */
    density: z.enum(['comfortable', 'compact']).default('comfortable').catch('comfortable'),
    /** Wrap long lines in code blocks rather than scrolling sideways. Every block's Wrap button flips it. */
    wrapCode: z.boolean().default(false).catch(false),
    /** Global shortcuts per command ID. */
    shortcuts: OWN_SHORTCUTS.shortcuts,
    /** Shortcuts inside the window per command ID. */
    windowShortcuts: OWN_SHORTCUTS.windowShortcuts,
    notifications: z.boolean().default(true).catch(true),
    /** Erase chats this long after their last message (core/storage/sqlite-chat-store.ts purgeDeleted). */
    keepChats: z.enum(KEEP_CHATS).default('forever').catch('forever'),
    /** Archive chats this long after their last message (11.13), while the window shows (shared/auto-archive.ts). */
    archiveChats: z.enum(ARCHIVE_CHATS).default('never').catch('never'),
    /** The times Snooze offers, in your order (shared/snooze.ts): a name, and when in words. */
    snoozeTimes: z
      .array(z.object({ name: z.string().max(SNOOZE_NAME_MAX), when: z.string().max(SNOOZE_WHEN_MAX) }))
      .max(MAX_SNOOZE_TIMES)
      .default(DEFAULT_SNOOZE_TIMES)
      .catch(DEFAULT_SNOOZE_TIMES),
    /** Only models on this Mac or your network, and nothing sent over the internet (shared/local-only.ts). */
    localOnly: z.boolean().default(false).catch(false),
    /** What reads replies aloud (12.25): one of this Mac's voices, or OpenAI's (core/ai/speech.ts). */
    reader: z.enum(['mac', 'openai']).default('mac').catch('mac'),
    /** The Mac voice it reads with, by name. Null for the one set in System Settings. */
    macVoice: z.string().nullable().default(null).catch(null),
    /** OpenAI's voice it reads with. */
    openaiVoice: z.enum(OPENAI_VOICES).default('coral').catch('coral'),
    /** How fast it reads, as a multiple of the voice's own pace (READ_SPEEDS). */
    readSpeed: z.number().min(0.5).max(2).default(1).catch(1),
    /** Who transcribes audio you attach (7.7): this Mac, or OpenAI (core/ai/transcription.ts). */
    transcriber: z.enum(TRANSCRIBER_IDS).default('mac').catch('mac'),
    /** Your own transcription server (12.25): where it is, and the model it's asked for. */
    customTranscription: z
      .object({ url: z.string().default(''), model: z.string().default('') })
      .default({ url: '', model: '' })
      .catch({ url: '', model: '' }),
    /**
     * You dictate with your own app (12.25): macOS Dictation, or one like Superwhisper. pockagent's
     * mic goes, and ⌘⇧D starts macOS Dictation in the composer.
     */
    dictationApp: z.boolean().default(false).catch(false),
    /** Whether a reply to a message you spoke (10.4) is read aloud by itself. Off unless you turn it on. */
    readSpokenReplies: z.boolean().default(false).catch(false),
    /** The language this Mac transcribes in, like `fr_FR`. Null for the Mac's own. */
    transcriptionLanguage: z.string().nullable().default(null).catch(null),
    /**
     * Tools that run without asking in every chat (9.1, Settings → Tools). None by default: each
     * asks first, and "Allow in this chat" covers one chat.
     */
    alwaysAllowedTools: z.array(z.string()).default([]).catch([]),
    /**
     * The mode a chat on Default works in while Claude Code works in its folder (9.12, Liam's list):
     * as Claude Code's own `defaultMode` says, Ask, Edits or Full access. Full access until you pick
     * (23 Dec, Liam), as T3 Code and Claude Code's own apps ship.
     */
    // One that doesn't read (a hand edit, a newer version's) asks, not the most permissive.
    harnessEdits: z.enum(HARNESS_EDITS).default('full').catch('ask'),
    /**
     * The same while Codex does. Null until you pick one: then it's the mode Claude Code's gives
     * (Ask for As in Claude Code), which both used before each had its own (`settingsToSave` keeps
     * it when that changes).
     */
    codexEdits: z.enum(CODEX_EDITS).nullable().default(null).catch(null),
    /**
     * Whether a chat asks you before it starts one on another model (start_chat's `model`: "review
     * it with Codex"). Off: it just starts, in the background, as you asked (27 Dec, Liam).
     */
    askBeforeOtherModel: z.boolean().default(false).catch(false),
    /**
     * Whether marking a chat done removes its own worktree, once nothing in it is only there, and
     * its branch once merged (15.3, Settings → Tools). On by default: no loose ends (Liam).
     */
    tidyWorktrees: z.boolean().default(true).catch(true),
    /**
     * The model a chat's workers run on (hand_off) when the model asking names none, or null for
     * the cheap one beside the chat's model (pickSmallModel), as titles use.
     */
    handOffModel: modelRef.nullable().default(null).catch(null),
    /**
     * How many workers may run (shared/hand-offs.ts): at once in a reply, of those on Claude Code or
     * Codex, in a reply, across the app. `harness` came later: saved caps without it get 2.
     */
    handOffCaps: z
      .object({
        atOnce: z.number().int().min(1).max(20),
        harness: z.number().int().min(1).max(20).default(HAND_OFF_CAPS.harness).catch(HAND_OFF_CAPS.harness),
        perReply: z.number().int().min(1).max(200),
        app: z.number().int().min(1).max(50),
      })
      .default(HAND_OFF_CAPS)
      .catch(HAND_OFF_CAPS),
    /**
     * Whether new chats' models may search the web with their provider's own search (9.4). Each
     * chat's Web toggle can turn it off or on for that chat.
     */
    webSearch: z.boolean().default(true).catch(true),
    /**
     * The tools each model gets (12.22), by tool group: a provider's (by its ID), and a model's
     * own where it differs (`providerId/modelId`). Only what was changed; the rest is the default
     * (shared/model-tools.ts).
     */
    modelTools: z
      .record(z.string(), z.partialRecord(z.enum(TOOL_GROUP_IDS), z.boolean()))
      .default({})
      .catch({}),
    /**
     * Whether a page that comes back nearly empty is loaded again in a hidden window that runs its
     * JavaScript (9.20), for links you attach and pages fetch_page reads.
     */
    pageScripts: z.boolean().default(true).catch(true),
    /**
     * Whether models get your calendar's and reminders' tools (9.10, Settings → Tools). Off until
     * you turn one on, which is when macOS asks.
     */
    macCalendar: z.boolean().default(false).catch(false),
    macReminders: z.boolean().default(false).catch(false),
    /**
     * Which provider's image model the make_image tool uses (14.6, Settings → Tools), by its ID:
     * null for the first connected one (OpenAI's, then Gemini's, then SpaceXSI's).
     */
    imageModel: z.string().nullable().default(null).catch(null),
    /**
     * The embedding model that searches by meaning (14.8, Settings → Tools): null for the first
     * there is (one on this Mac, then OpenAI's, then Gemini's). A picked one that can't be had is
     * never swapped for another.
     */
    embeddingModel: z.object({ providerId: z.string(), modelId: z.string() }).nullable().default(null).catch(null),
    /**
     * MCP servers you've added (9.6, Settings → Tools), run on this Mac. Their secret environment
     * values are in the Keychain (mcp-secrets.json), not here.
     */
    mcpServers: z.array(mcpServerSchema).default([]).catch([]),
    /**
     * What you said about Claude Code's MCP servers (9.24) and plugins' (9.9), which pockagent reads
     * but never changes: the ones you turned off here, and for each folder whose .mcp.json adds
     * servers, whether to use them.
     */
    /** Plugins you turned off (9.9), by ID; yours are on, and Claude Code's where it has them on. */
    plugins: z
      .object({ off: z.array(z.string()).default([]) })
      .default({ off: [] })
      .catch({ off: [] }),
    /** Skills you turned off (9.8), by ID; every other skill is on. */
    skills: z
      .object({ off: z.array(z.string()).default([]) })
      .default({ off: [] })
      .catch({ off: [] }),
    claudeCodeMcp: z
      .object({
        off: z.array(z.string()).default([]),
        folders: z.record(z.string(), z.enum(['allowed', 'denied'])).default({}),
      })
      .default({ off: [], folders: {} })
      .catch({ off: [], folders: {} }),
    /** Stop before sending or saving keys, tokens and passwords, and offer to mask them (shared/secrets.ts). */
    checkSecrets: z.boolean().default(true).catch(true),
    /**
     * What the clipboard chip shows when the window opens (shared/clipboard-chip.ts). Off until you
     * turn it on (Liam's list), so what you copied isn't on screen each time it opens.
     */
    clipboardChip: z.enum(CLIPBOARD_CHIP_IDS).default('off').catch('off'),
    /**
     * Whether ⌘K and the suggestions offer what the app you opened pockagent from has (10.1): a
     * browser's tab, Finder's selection, or the app's name. Off, the app isn't looked at. Named for
     * the chip it was until 18 December 2026, so settings.json keeps its key.
     */
    cameFromChip: z.enum(['show', 'off']).default('show').catch('show'),
    /**
     * Whether what you copy is kept (10.3, Settings → Privacy): text and images, the newest 100 for a
     * week, in the encrypted database, for ⌘K → Clipboard history. Off until you turn it on.
     */
    clipboardHistory: z.boolean().default(false).catch(false),
    /**
     * Whether the command-line tool works (10.8, Settings → General): a socket only you can open,
     * and `pockagent` in ~/.local/bin. Off until you turn it on.
     */
    commandLine: z.boolean().default(false).catch(false),
    /** Whether an empty chat suggests things to ask about what's on offer (10.6). */
    suggestions: z.boolean().default(true).catch(true),
    launchAtLogin: z.boolean().default(false).catch(false),
    /**
     * The vault (11.11): the folder Export… saves notes to, one file each. Null until you pick
     * one, which the first save asks for.
     */
    vaultFolder: z.string().nullable().default(null).catch(null),
    /**
     * Backups (11.7): the folder a copy of your chats and settings goes to once a day, keeping the
     * newest 7. Null, so none, until you pick one.
     */
    backupFolder: z.string().nullable().default(null).catch(null),
    /** Where "Open chat in editor" opens chats (shared/editors.ts). */
    editor: z.enum(EDITOR_IDS).default('default').catch('default'),
    /**
     * Your terminal (shared/terminals.ts), for Continue on… and Open in terminal. Null until you
     * pick one: then the first you have, Ghostty first.
     */
    terminal: z.enum(TERMINAL_IDS).nullable().default(null).catch(null),
    /**
     * Keep the last few model requests in memory, to inspect (core/ai/recorder.ts). Null until you
     * choose, which means on in dev builds and off in the installed app.
     */
    recordRequests: z.boolean().nullable().default(null).catch(null),
    /** Look for a new version at launch and once a day (13.4, core/updates/updates.ts). */
    checkForUpdates: z.boolean().default(true).catch(true),
    /** Whether Settings → General ends with Mangle's card. Its × turns it off for good. */
    mangleCard: z.boolean().default(true).catch(true),
    /** Whether Settings → General shows Agent Path's card (the VS Code extension). Its × turns it off for good. */
    agentPathCard: z.boolean().default(true).catch(true),
    /** A daily or monthly amount to be warned about as you near it (shared/spending.ts). Null for none. */
    spendingLimit: spendingLimit.nullable().default(null).catch(null),
    /**
     * Your API keys' names, the extra keys you have, and their own spending limits, by provider ID
     * (8.16a, shared/accounts.ts). The keys themselves are in keys.json. Claude Code's extra logins
     * too, with their config folders (8.16b).
     */
    accounts: z
      .record(
        z.string(),
        z.object({
          name: z.string().optional(),
          removed: z.boolean().optional(),
          limit: spendingLimit.optional(),
          folder: z.string().optional(),
        }),
      )
      .default({})
      .catch({}),
  })
  // The two kinds of shortcut are filled in together, so each can see what the other has taken.
  .transform((settings) => ({ ...settings, ...withDefaults(settings) }))
  // A theme of yours that's been deleted is pockagent's again.
  .transform((settings) =>
    isBuiltIn(settings.theme) || settings.customThemes.some((t) => t.id === settings.theme)
      ? settings
      : { ...settings, theme: 'pockagent' },
  )
  .transform((settings) => ({
    ...settings,
    codexEdits:
      settings.codexEdits ?? (settings.harnessEdits === 'claude-code' ? ('ask' as const) : settings.harnessEdits),
  }))

export type Settings = z.output<typeof settingsSchema>
export type Appearance = Settings['appearance']
export type WindowOpens = Settings['windowOpens']
export type ClickAwayChoice = Settings['clickAwaySmall']
export type Theme = Settings['theme']

/** Reads settings from anything (a parsed file, a patch merged over the current settings). */
export function parseSettings(raw: unknown): Settings {
  return settingsSchema.parse(raw && typeof raw === 'object' ? raw : {})
}

export const DEFAULT_SETTINGS: Settings = parseSettings({})

/**
 * Settings with each "until you choose" decided, as main sends them to the UI and uses them itself.
 * Record requests is on in dev builds (`pnpm dev`) and off in the installed app. Only main knows
 * which this is, so the UI never has to work it out too.
 */
export const resolveSettings = (settings: Settings, dev: boolean): Settings => ({
  ...settings,
  recordRequests: settings.recordRequests ?? dev,
})

/**
 * What settings.json keeps once `patch` is applied to `saved` (what it kept before). Shortcuts are
 * only the ones you set yourself, not the defaults filled in around them, so a default added or
 * changed in a later version still reaches you, and one left off for a clash comes back once its
 * keys are free. Settings sends every shortcut of a kind, so only the ones that changed count, and
 * one set back to its default stops being yours.
 */
export function settingsToSave(saved: Record<string, unknown>, patch: Partial<Settings>): Record<string, unknown> {
  const current = parseSettings(saved)
  const next: Record<string, unknown> = { ...saved, ...patch }
  // Codex's mode followed Claude Code's until it had its own: changing Claude Code's keeps it.
  if (patch.harnessEdits && patch.codexEdits === undefined && !CODEX_EDITS.includes(saved.codexEdits as CodexEdits))
    next.codexEdits = current.codexEdits
  for (const kind of ['shortcuts', 'windowShortcuts'] as const) {
    const changes = patch[kind]
    if (!changes) continue
    // Older versions saved every default too; those stop counting as yours here.
    const own = Object.fromEntries(
      Object.entries(OWN_SHORTCUTS[kind].parse(saved[kind])).filter(([id, keys]) => keys !== DEFAULTS[kind][id]),
    )
    for (const [id, keys] of Object.entries(changes)) {
      if (keys === current[kind][id]) continue
      if (keys === DEFAULTS[kind][id]) delete own[id]
      else own[id] = keys
    }
    next[kind] = own
  }
  return next
}
