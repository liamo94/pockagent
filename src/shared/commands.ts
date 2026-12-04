import { canCompact } from './compaction'
import type { Chat, Message } from './types'

/** What a command can know about the app when deciding whether it applies, and what it's called. */
export interface CommandContext {
  /** The chat on screen, or null for a new one. */
  chat: Chat | null
  messages: Message[]
  /** A reply or a summary is running in the chat. */
  busy: boolean
  lastReply: string | null
  providerName: string | null
  modelName: string | null
  expanded: boolean
  pinned: boolean
}

export interface CommandDefinition {
  id: string
  /** Its name in Settings and the shortcut list. */
  title: string
  /** What ⌘K calls it right now, when that changes, e.g. "Collapse window" once it's expanded. */
  label?: (ctx: CommandContext) => string
  /** 'main' runs in the main process; 'window' runs in the UI, which main asks to when it starts one. */
  runsIn: 'main' | 'window'
  /**
   * The default shortcut inside the window, as an accelerator (shared/shortcuts.ts). Every command
   * can be given one in Settings; this is only the default.
   */
  shortcut?: string
  /** Can have a system-wide shortcut, with this default ('' for none). */
  globalShortcut?: string
  /** Whether it applies right now. ⌘K hides it and its shortcut does nothing when it doesn't. */
  when?: (ctx: CommandContext) => boolean
  /** False for commands ⌘K shouldn't list, like opening ⌘K. */
  inPalette?: false
}

const hasMessages = (ctx: CommandContext): boolean => ctx.messages.some((m) => m.role !== 'summary')

/**
 * Everything you can do, in the order ⌘K and Settings list it. Shortcuts, Settings and ⌘K read
 * this list; main runs the 'main' commands (core/commands) and the UI the 'window' ones.
 */
export const COMMANDS = [
  {
    id: 'toggle-window',
    title: 'Show or hide pockagent',
    runsIn: 'main',
    globalShortcut: 'Control+Alt+Space',
    inPalette: false,
  },
  { id: 'open-palette', title: 'Command palette', runsIn: 'window', shortcut: 'Command+K', inPalette: false },
  {
    id: 'choose-provider',
    title: 'Choose provider',
    label: (ctx) => `Provider: ${ctx.providerName}`,
    runsIn: 'window',
    when: (ctx) => !!ctx.providerName,
  },
  {
    id: 'choose-model',
    title: 'Choose model',
    label: (ctx) => `Model: ${ctx.modelName}`,
    runsIn: 'window',
    when: (ctx) => !!ctx.providerName,
  },
  {
    id: 'new-chat',
    title: 'New chat',
    runsIn: 'window',
    shortcut: 'Command+N',
    globalShortcut: 'Control+Alt+N',
  },
  { id: 'open-chat', title: 'Open chat…', runsIn: 'window' },
  {
    id: 'toggle-expanded',
    title: 'Expand or collapse window',
    label: (ctx) => (ctx.expanded ? 'Collapse window' : 'Expand window'),
    runsIn: 'main',
    shortcut: 'Shift+Command+E',
  },
  {
    id: 'toggle-pinned',
    title: 'Pin or unpin window',
    label: (ctx) => (ctx.pinned ? 'Unpin window' : 'Pin window'),
    runsIn: 'main',
  },
  { id: 'hide-window', title: 'Hide window', runsIn: 'main', shortcut: 'Command+W' },
  { id: 'open-settings', title: 'Settings', runsIn: 'window', shortcut: 'Command+,' },
  {
    id: 'paste-last-reply',
    title: 'Paste last reply into previous app',
    runsIn: 'window',
    shortcut: 'Command+Enter',
    when: (ctx) => !!ctx.lastReply,
  },
  { id: 'archive-chat', title: 'Archive chat', runsIn: 'window', when: (ctx) => !!ctx.chat && !ctx.chat.archivedAt },
  { id: 'unarchive-chat', title: 'Unarchive chat', runsIn: 'window', when: (ctx) => !!ctx.chat?.archivedAt },
  {
    id: 'copy-summary',
    title: 'Copy summary of chat',
    runsIn: 'window',
    when: (ctx) => !!ctx.chat && hasMessages(ctx),
  },
  {
    id: 'compact-chat',
    title: 'Compact chat',
    runsIn: 'window',
    // Only when there's something older than your latest message to summarise.
    when: (ctx) => !!ctx.chat && !ctx.busy && canCompact(ctx.messages),
  },
  {
    id: 'stop-reply',
    title: 'Stop reply',
    runsIn: 'window',
    shortcut: 'Command+.',
    when: (ctx) => !!ctx.chat && ctx.busy,
  },
] as const satisfies readonly CommandDefinition[]

type Commands = (typeof COMMANDS)[number]
export type CommandId = Commands['id']
export type MainCommandId = Extract<Commands, { runsIn: 'main' }>['id']
export type WindowCommandId = Extract<Commands, { runsIn: 'window' }>['id']

/** Commands that can have a system-wide shortcut. */
export const GLOBAL_COMMANDS = COMMANDS.filter((c) => 'globalShortcut' in c)

export const findCommand = (id: string): CommandDefinition | undefined => COMMANDS.find((c) => c.id === id)

export const commandApplies = (command: CommandDefinition, ctx: CommandContext): boolean => command.when?.(ctx) ?? true

/** What ⌘K calls the command right now. */
export const commandLabel = (command: CommandDefinition, ctx: CommandContext): string =>
  command.label?.(ctx) ?? command.title

/** Each command's default shortcut of one kind, by ID. */
export const defaultShortcuts = (kind: 'shortcut' | 'globalShortcut'): Record<string, string> =>
  Object.fromEntries(COMMANDS.flatMap((c) => (kind in c ? [[c.id, (c as CommandDefinition)[kind]!]] : [])))
