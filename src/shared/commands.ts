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
  title: string | ((ctx: CommandContext) => string)
  /** 'main' runs in the main process; 'window' runs in the UI, which main asks to when it starts one. */
  runsIn: 'main' | 'window'
  /** Can have a system-wide shortcut, set in Settings (defaults in DEFAULT_SHORTCUTS). */
  global?: boolean
  /** The shortcut inside the window, as an Electron accelerator. */
  shortcut?: string
  /** Whether it applies right now. ⌘K hides it and its shortcut does nothing when it doesn't. */
  when?: (ctx: CommandContext) => boolean
  /** False for commands ⌘K shouldn't list, like opening ⌘K. */
  inPalette?: false
}

const hasMessages = (ctx: CommandContext): boolean => ctx.messages.some((m) => m.role !== 'summary')

/**
 * Everything you can do, in the order ⌘K lists it. Global shortcuts, Settings and ⌘K read this
 * list; main runs the 'main' commands (core/commands) and the UI the 'window' ones.
 */
export const COMMANDS = [
  { id: 'toggle-window', title: 'Show or hide pockagent', runsIn: 'main', global: true, inPalette: false },
  { id: 'open-palette', title: 'Command palette', runsIn: 'window', shortcut: 'Command+K', inPalette: false },
  {
    id: 'choose-provider',
    title: (ctx) => `Provider: ${ctx.providerName}`,
    runsIn: 'window',
    when: (ctx) => !!ctx.providerName,
  },
  {
    id: 'choose-model',
    title: (ctx) => `Model: ${ctx.modelName}`,
    runsIn: 'window',
    when: (ctx) => !!ctx.providerName,
  },
  { id: 'new-chat', title: 'New chat', runsIn: 'window', global: true, shortcut: 'Command+N' },
  {
    id: 'toggle-expanded',
    title: (ctx) => (ctx.expanded ? 'Collapse window' : 'Expand window'),
    runsIn: 'main',
    shortcut: 'Command+Shift+E',
  },
  { id: 'toggle-pinned', title: (ctx) => (ctx.pinned ? 'Unpin window' : 'Pin window'), runsIn: 'main' },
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

/** Commands that can have a system-wide shortcut. Their titles never change. */
export const GLOBAL_COMMANDS = COMMANDS.filter((c): c is Extract<Commands, { global: true }> => 'global' in c)

export const findCommand = (id: string): CommandDefinition | undefined => COMMANDS.find((c) => c.id === id)

export const commandApplies = (command: CommandDefinition, ctx: CommandContext): boolean => command.when?.(ctx) ?? true

export const commandTitle = (command: CommandDefinition, ctx: CommandContext): string =>
  typeof command.title === 'function' ? command.title(ctx) : command.title
