import { CLICK_AWAY_NAMES, DENSITY_NAMES, MESSAGE_FONT_NAMES } from './appearance'
import { CLIPBOARD_CHIP, CLIPBOARD_CHIP_IDS } from './clipboard-chip'
import { COMMANDS, GLOBAL_COMMANDS, WINDOW_OPENS_NAMES } from './commands'
import { numberedFamily, numberedTitle } from './shortcuts'
import { EDITOR_IDS, EDITORS } from './editors'
import { THINKING_LEVELS, thinkingName } from './reasoning'
import { themeName } from './custom-themes'
import { THEME_IDS, THEME_NAMES, THEMES } from './themes'
import {
  ARCHIVE_CHATS,
  ARCHIVE_CHATS_NAMES,
  CACHE_TTL_NAMES,
  CACHE_TTLS,
  CODEX_EDITS,
  HARNESS_EDITS,
  HARNESS_EDITS_NAMES,
  KEEP_CHATS,
  KEEP_CHATS_NAMES,
  type Settings,
} from './settings'

/**
 * Every setting in ⌘K (8.15f): typing its name ("cache", "wrap") finds it, and `,` first lists
 * them all. A switch flips in place, a choice with a few options opens a list, and the rest open
 * Settings at their row. Anything that deletes or can't be undone only opens its row.
 */

type SwitchKey =
  | 'wrapCode'
  | 'localOnly'
  | 'checkSecrets'
  | 'notifications'
  | 'launchAtLogin'
  | 'recordRequests'
  | 'webSearch'
  | 'suggestions'
  | 'readSpokenReplies'
  | 'clipboardHistory'
  | 'commandLine'
  | 'pageScripts'
  | 'tidyWorktrees'
  | 'askBeforeOtherModel'
  | 'checkForUpdates'
type ChoiceKey =
  | 'appearance'
  | 'theme'
  | 'messageFont'
  | 'density'
  | 'windowOpens'
  | 'clickAwaySmall'
  | 'clickAwayExpanded'
  | 'cacheTtl'
  | 'newChatThinking'
  | 'clipboardChip'
  | 'cameFromChip'
  | 'editor'
  | 'keepChats'
  | 'archiveChats'
  | 'harnessEdits'
  | 'codexEdits'

interface Base {
  /** Its label in Settings, which its row is found by (`data-setting`). */
  label: string
  /** The Settings section it's in, by title (`data-section`). */
  section: string
  /** Other words that find it. */
  words?: string[]
}

export type SettingEntry =
  | (Base & { kind: 'switch'; key: SwitchKey })
  | (Base & { kind: 'choice'; key: ChoiceKey; options: { value: string; name: string }[] })
  | (Base & { kind: 'jump' })
  /** A command's shortcut (12.19): its row in Shortcuts anywhere or Shortcuts in pockagent. */
  | (Base & { kind: 'shortcut'; command: string; scope: 'shortcuts' | 'windowShortcuts' })

const options = <T extends string>(
  values: readonly T[],
  name: (value: T) => string,
): { value: string; name: string }[] => values.map((value) => ({ value, name: name(value) }))

export const SETTING_ENTRIES: SettingEntry[] = [
  { kind: 'jump', label: 'Add another key', section: 'Add a provider', words: ['api key', 'provider', 'account'] },
  { kind: 'jump', label: 'Default model', section: 'Chat', words: ['new chats'] },
  { kind: 'jump', label: 'Persona', section: 'Chat', words: ['new chats'] },
  {
    kind: 'choice',
    key: 'newChatThinking',
    label: 'Thinking',
    section: 'Chat',
    words: ['reasoning', 'effort', 'new chats'],
    options: options(THINKING_LEVELS, thinkingName),
  },
  {
    kind: 'choice',
    key: 'cacheTtl',
    label: 'Prompt cache',
    section: 'Chat',
    words: ['cache', 'ttl'],
    options: options(CACHE_TTLS, (t) => CACHE_TTL_NAMES[t]),
  },
  { kind: 'jump', label: 'Quick answers', section: 'Chat', words: ['quick model'] },
  {
    kind: 'choice',
    key: 'archiveChats',
    label: 'Move old chats to Done',
    section: 'Chat',
    words: ['archive chats', 'auto archive', 'old chats', 'tidy'],
    options: options(ARCHIVE_CHATS, (a) => ARCHIVE_CHATS_NAMES[a]),
  },
  { kind: 'jump', label: 'Snooze times', section: 'Chat', words: ['snooze', 'remind', 'later'] },
  { kind: 'jump', label: 'Translate into', section: 'Chat', words: ['language'] },
  { kind: 'jump', label: 'Custom instructions', section: 'Chat', words: ['system prompt'] },
  { kind: 'jump', label: 'Memory', section: 'Memory', words: ['facts', 'remember'] },
  { kind: 'jump', label: 'Personas', section: 'Personas' },
  { kind: 'jump', label: 'Projects', section: 'Projects', words: ['folders'] },
  { kind: 'jump', label: 'Tags', section: 'Tags', words: ['labels', 'rename tag', 'delete tag'] },
  { kind: 'jump', label: 'Vault', section: 'Vault', words: ['obsidian', 'saved notes', 'notes folder'] },
  { kind: 'jump', label: 'Data', section: 'Data', words: ['export everything', 'import', 'zip', 'another mac'] },
  { kind: 'jump', label: 'Saved prompts', section: 'Saved prompts' },
  { kind: 'jump', label: 'Tools', section: 'Tools', words: ['allow', 'approval', 'always allowed'] },
  { kind: 'switch', key: 'webSearch', label: 'Web search', section: 'Tools', words: ['internet', 'google'] },
  {
    kind: 'switch',
    key: 'pageScripts',
    label: 'Run pages’ JavaScript',
    section: 'Tools',
    words: ['javascript', 'scripts', 'links', 'fetch'],
  },
  {
    kind: 'choice',
    key: 'harnessEdits',
    label: 'Claude Code in a project',
    section: 'Tools',
    words: ['mode', 'accept edits', 'ask first', 'permissions', 'allow edits', 'full access', 'bypass'],
    options: options(HARNESS_EDITS, (e) => HARNESS_EDITS_NAMES[e]),
  },
  {
    kind: 'choice',
    key: 'codexEdits',
    label: 'Codex in a project',
    section: 'Tools',
    words: ['mode', 'approvals', 'ask first', 'permissions', 'allow edits', 'full access', 'sandbox'],
    options: options(CODEX_EDITS, (e) => HARNESS_EDITS_NAMES[e]),
  },
  {
    kind: 'switch',
    key: 'askBeforeOtherModel',
    label: 'Ask before another model',
    section: 'Tools',
    words: ['start chat', 'new thread', 'codex', 'review', 'approval'],
  },
  {
    kind: 'switch',
    key: 'tidyWorktrees',
    label: 'Tidy worktrees when done',
    section: 'Tools',
    words: ['git', 'branch', 'clean up', 'remove', 'delete', 'merged', 'mark done'],
  },
  { kind: 'jump', label: 'Tool log', section: 'Tools', words: ['history', 'ran'] },
  {
    kind: 'jump',
    label: 'Hand-off model',
    section: 'Tools',
    words: ['hand off', 'subagent', 'worker', 'cheap model', 'delegate'],
  },
  {
    kind: 'jump',
    label: 'Workers',
    section: 'Tools',
    words: ['hand off', 'subagents', 'at once', 'parallel', 'caps', 'limit', 'how many'],
  },
  {
    kind: 'jump',
    label: 'Claude Code or Codex workers',
    section: 'Tools',
    words: ['hand off', 'subagents', 'harness', 'worktree', 'at once', 'caps', 'limit', 'how many'],
  },
  { kind: 'jump', label: 'Make images', section: 'Tools', words: ['pictures', 'image model', 'draw', 'gpt image'] },
  {
    kind: 'jump',
    label: 'Search by meaning',
    section: 'Tools',
    words: ['embeddings', 'embedding model', 'vectors', 'semantic', 'knowledge'],
  },
  // Opens their rows rather than flipping: turning one on asks macOS (9.10).
  { kind: 'jump', label: 'Calendar', section: 'Tools', words: ['events', 'eventkit'] },
  { kind: 'jump', label: 'Reminders', section: 'Tools', words: ['todo', 'tasks', 'eventkit'] },
  { kind: 'jump', label: 'Skills', section: 'Skills', words: ['skill', 'SKILL.md', 'instructions'] },
  { kind: 'jump', label: 'Plugins', section: 'Plugins', words: ['plugin', 'extension', 'commands', 'install'] },
  {
    kind: 'jump',
    label: 'MCP servers',
    section: 'MCP servers',
    words: ['mcp', 'model context protocol', 'server', 'tools'],
  },
  { kind: 'jump', label: 'Transcribe audio with', section: 'Audio', words: ['transcription', 'speech'] },
  { kind: 'jump', label: 'Spending limit', section: 'Usage', words: ['budget', 'cost', 'money'] },
  { kind: 'jump', label: 'Shortcuts anywhere', section: 'Shortcuts anywhere', words: ['hotkeys', 'global'] },
  { kind: 'jump', label: 'Shortcuts in pockagent', section: 'Shortcuts in pockagent', words: ['hotkeys', 'keys'] },
  {
    kind: 'choice',
    key: 'appearance',
    label: 'Appearance',
    section: 'Appearance',
    words: ['dark', 'light'],
    options: options(['system', 'light', 'dark'] as const, (a) => a.charAt(0).toUpperCase() + a.slice(1)),
  },
  {
    kind: 'choice',
    key: 'theme',
    label: 'Theme',
    section: 'Appearance',
    words: ['colours', 'colors', ...THEMES.filter((t) => t.id !== 'pockagent').map((t) => t.id)],
    options: options(THEME_IDS, (t) => THEME_NAMES[t]),
  },
  { kind: 'jump', label: 'Accent colour', section: 'Appearance', words: ['accent', 'highlight', 'tint'] },
  { kind: 'jump', label: 'Text size', section: 'Appearance', words: ['zoom', 'font size', 'bigger', 'smaller'] },
  {
    kind: 'choice',
    key: 'messageFont',
    label: 'Message font',
    section: 'Appearance',
    words: ['serif', 'rounded', 'typeface'],
    options: options(['system', 'rounded', 'serif'] as const, (f) => MESSAGE_FONT_NAMES[f]),
  },
  {
    kind: 'choice',
    key: 'density',
    label: 'Density',
    section: 'Appearance',
    words: ['compact', 'comfortable', 'spacing'],
    options: options(['comfortable', 'compact'] as const, (d) => DENSITY_NAMES[d]),
  },
  {
    kind: 'choice',
    key: 'windowOpens',
    label: 'Window opens',
    section: 'Appearance',
    words: ['position', 'cursor', 'centre', 'center', 'menu bar'],
    options: options(['cursor', 'last', 'centre', 'tray'] as const, (o) => WINDOW_OPENS_NAMES[o]),
  },
  {
    kind: 'choice',
    key: 'clickAwaySmall',
    label: 'Small window, when you click away',
    section: 'Appearance',
    words: ['hide', 'close', 'blur', 'keep open', 'stay', 'behind', 'drag', 'click away'],
    options: options(['keep', 'behind', 'hide'] as const, (c) => CLICK_AWAY_NAMES[c]),
  },
  {
    kind: 'choice',
    key: 'clickAwayExpanded',
    label: 'Expanded window, when you click away',
    section: 'Appearance',
    words: ['hide', 'close', 'blur', 'keep open', 'stay', 'behind', 'drag', 'click away'],
    options: options(['keep', 'behind', 'hide'] as const, (c) => CLICK_AWAY_NAMES[c]),
  },
  { kind: 'switch', key: 'wrapCode', label: 'Wrap long lines in code', section: 'Appearance', words: ['wrap'] },
  { kind: 'switch', key: 'localOnly', label: 'Local only', section: 'Privacy', words: ['offline'] },
  { kind: 'switch', key: 'checkSecrets', label: 'Check for secrets', section: 'Privacy', words: ['mask', 'tokens'] },
  {
    kind: 'choice',
    key: 'keepChats',
    label: 'Keep chats',
    section: 'Privacy',
    words: ['erase', 'retention', 'history'],
    options: options(KEEP_CHATS, (k) => KEEP_CHATS_NAMES[k]),
  },
  {
    kind: 'switch',
    key: 'clipboardHistory',
    label: 'Clipboard history',
    section: 'Privacy',
    words: ['copied', 'paste', 'history'],
  },
  { kind: 'jump', label: 'Recovery code', section: 'Privacy', words: ['database key'] },
  { kind: 'jump', label: 'Folders that can run ! commands', section: 'Privacy', words: ['shell', 'commands'] },
  { kind: 'switch', key: 'notifications', label: 'Notifications', section: 'General', words: ['notify'] },
  {
    kind: 'choice',
    key: 'clipboardChip',
    label: 'Clipboard chip',
    section: 'General',
    words: ['paste'],
    options: options(CLIPBOARD_CHIP_IDS, (id) => CLIPBOARD_CHIP[id]),
  },
  {
    kind: 'choice',
    key: 'cameFromChip',
    label: 'App you came from',
    section: 'General',
    words: ['browser', 'tab', 'finder', 'frontmost'],
    options: [
      { value: 'show', name: 'Show' },
      { value: 'off', name: 'Never' },
    ],
  },
  {
    kind: 'switch',
    key: 'suggestions',
    label: 'Suggestions in an empty chat',
    section: 'General',
    words: ['ideas', 'empty', 'start'],
  },
  {
    kind: 'switch',
    key: 'readSpokenReplies',
    label: 'Read replies to what you say',
    section: 'Audio',
    words: ['voice', 'speak', 'aloud', 'speech'],
  },
  {
    kind: 'switch',
    key: 'commandLine',
    label: 'Command-line tool',
    section: 'General',
    words: ['terminal', 'cli', 'shell', 'pipe'],
  },
  { kind: 'switch', key: 'launchAtLogin', label: 'Launch at login', section: 'General', words: ['startup'] },
  {
    kind: 'choice',
    key: 'editor',
    label: 'Editor',
    section: 'General',
    words: ['vscode', 'cursor', 'zed'],
    options: options(EDITOR_IDS, (id) => EDITORS[id].name),
  },
  // A jump, not a choice: Settings lists only the terminals on this Mac.
  { kind: 'jump', label: 'Terminal', section: 'General', words: ['ghostty', 'iterm', 'warp', 'default terminal'] },
  { kind: 'switch', key: 'recordRequests', label: 'Record requests', section: 'Developer', words: ['inspector'] },
  {
    kind: 'switch',
    key: 'checkForUpdates',
    label: 'Check for updates automatically',
    section: 'About',
    words: ['update', 'version', 'upgrade'],
  },
  {
    kind: 'jump',
    label: 'VS Code extension',
    section: 'About',
    // Not 'vscode' or 'editor': those find the Editor setting.
    words: ['agent path', 'extension', 'marketplace'],
  },
  { kind: 'jump', label: 'Report a problem', section: 'About', words: ['bug', 'crash', 'feedback', 'issue'] },
  { kind: 'jump', label: 'Licences', section: 'About', words: ['license', 'open source', 'credits', 'notices'] },
  // Each command's shortcut, labelled as its row in Settings is (12.19). Listed only when you ask
  // for a shortcut (`shortcutQuery`), or every command would show up twice.
  ...GLOBAL_COMMANDS.map((c): SettingEntry => ({
    kind: 'shortcut',
    label: c.title,
    section: 'Shortcuts anywhere',
    command: c.id,
    scope: 'shortcuts',
  })),
  // A set of nine (⌘1 to ⌘9) is one entry, under its first.
  ...COMMANDS.filter((c) => !('inWindow' in c) && (numberedFamily(c.id)?.n ?? 1) === 1).map((c): SettingEntry => ({
    kind: 'shortcut',
    label: numberedFamily(c.id) ? numberedTitle(numberedFamily(c.id)!.family) : c.title,
    section: 'Shortcuts in pockagent',
    command: c.id,
    scope: 'windowShortcuts',
  })),
]

/** Words that ask for a shortcut, and ones that only join the rest ("shortcut for new chat"). */
const SHORTCUT_WORDS = /^(shortcuts?|hotkeys?|keys?|keyboard)$/
const FILLER = /^(for|to|of|the|a)$/

/**
 * The rest of a search that asks for a shortcut ("shortcut for new chat" → "new chat"), to find
 * that command's shortcut by (12.19), or null when it doesn't ask for one.
 */
export function shortcutQuery(query: string): string | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.some((w) => SHORTCUT_WORDS.test(w))) return null
  return words.filter((w) => !SHORTCUT_WORDS.test(w) && !FILLER.test(w)).join(' ')
}

/**
 * What names a setting in ⌘K and Settings: its label, or for a shortcut its command and where it
 * works, as a shortcut's row can share its label with another setting ("Tool log"), and New chat
 * has a shortcut anywhere and one in pockagent.
 */
export const settingKey = (entry: SettingEntry): string =>
  entry.kind === 'shortcut' ? `shortcut:${entry.scope}:${entry.command}` : entry.label

/** A setting by its key (`settingKey`). */
export const settingEntry = (key: string): SettingEntry | undefined =>
  SETTING_ENTRIES.find((e) => settingKey(e) === key)

/** The words ⌘K searches a setting by. */
export const settingWords = (entry: SettingEntry): string =>
  [entry.label, entry.section, ...(entry.words ?? [])].join('\n')

/** What a setting is set to now, for its row: "On", "1 hour", or null for one that opens Settings. */
export function settingValue(entry: SettingEntry, settings: Settings): string | null {
  if (entry.kind === 'switch') return settings[entry.key] ? 'On' : 'Off'
  // Its keys as an accelerator ("Command+N"), which the UI shows as ⌘N; "None" when unset.
  if (entry.kind === 'shortcut') return settings[entry.scope][entry.command] || 'None'
  if (entry.kind === 'choice') {
    if (entry.key === 'theme') return themeName(settings.theme, settings.customThemes)
    const value = String(settings[entry.key])
    return entry.options.find((o) => o.value === value)?.name ?? value
  }
  return null
}
