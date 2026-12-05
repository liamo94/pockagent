import { canCompact } from './compaction'
import { EDITORS, type EditorId } from './editors'
import { lastCodeBlock } from './markdown'
import type { Appearance, Chat, Message, ProviderInfo } from './types'

/** What a command can know about the app when deciding whether it applies, and what it's called. */
export interface CommandContext {
  /** The chat on screen, or null for a new one. */
  chat: Chat | null
  messages: Message[]
  /** A message picked with ⌥↑ or ⌥↓, so C, E and R act on it. */
  messageSelected: boolean
  /** A reply or a summary is running in the chat. */
  busy: boolean
  lastReply: string | null
  providerName: string | null
  modelName: string | null
  expanded: boolean
  pinned: boolean
  /** You hid the sidebar of the expanded window. */
  sidebarHidden: boolean
  /** Every chat, archived ones too, most recently active first. */
  chats: Chat[]
  /** The newest chat with a reply you haven't seen, apart from this one. */
  nextUnreadChatId: string | null
  /** How many chats have a reply or a summary running. */
  runningChats: number
  /** The chat you deleted last in this session, while it can still come back. */
  deletedChat: Chat | null
  providers: ProviderInfo[]
  appearance: Appearance
  editor: EditorId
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

export const APPEARANCE_NAMES: Record<Appearance, string> = { system: 'System', light: 'Light', dark: 'Dark' }

const hasMessages = (ctx: CommandContext): boolean => ctx.messages.some((m) => m.role !== 'summary')
/** The chat's last message, when it's a finished reply that can be rerun. */
const rerunnableReply = (ctx: CommandContext): Message | null => {
  const last = ctx.messages.at(-1)
  return ctx.chat && !ctx.busy && last?.role === 'assistant' ? last : null
}

/** The chats in the sidebar, newest first. */
export const listedChats = (ctx: CommandContext): Chat[] => ctx.chats.filter((c) => !c.archivedAt)
/** Somewhere ⌃Tab can go: a chat in the sidebar other than this one. */
const canSwitchChat = (ctx: CommandContext): boolean => listedChats(ctx).some((c) => c.id !== ctx.chat?.id)

export const CHAT_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const
export type GoToChatId = `go-to-chat-${(typeof CHAT_NUMBERS)[number]}`

/** ⌘1 to ⌘9 open the sidebar's first nine chats. */
const goToChat = <N extends (typeof CHAT_NUMBERS)[number]>(n: N) =>
  ({
    id: `go-to-chat-${n}`,
    title: `Go to chat ${n}`,
    runsIn: 'window',
    shortcut: `Command+${n}`,
    when: (ctx: CommandContext) => !!listedChats(ctx)[n - 1],
    inPalette: false,
  }) as const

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
    id: 'cycle-chats',
    title: 'Cycle recent chats',
    runsIn: 'window',
    shortcut: 'Control+Tab',
    when: canSwitchChat,
    inPalette: false,
  },
  {
    id: 'cycle-chats-back',
    title: 'Cycle recent chats backwards',
    runsIn: 'window',
    shortcut: 'Control+Shift+Tab',
    when: canSwitchChat,
    inPalette: false,
  },
  ...CHAT_NUMBERS.map(goToChat),
  { id: 'next-unread-chat', title: 'Next unread chat', runsIn: 'window', when: (ctx) => !!ctx.nextUnreadChatId },
  {
    id: 'running-chats',
    title: 'Running chats…',
    label: (ctx) => `Running chats (${ctx.runningChats})…`,
    runsIn: 'window',
    when: (ctx) => ctx.runningChats > 0,
  },
  {
    id: 'reopen-deleted-chat',
    title: 'Reopen deleted chat',
    label: (ctx) => `Reopen “${ctx.deletedChat?.title}”`,
    runsIn: 'window',
    when: (ctx) => !!ctx.deletedChat,
  },
  {
    id: 'toggle-expanded',
    title: 'Expand or collapse window',
    label: (ctx) => (ctx.expanded ? 'Collapse window' : 'Expand window'),
    runsIn: 'main',
    shortcut: 'Shift+Command+E',
  },
  {
    id: 'toggle-sidebar',
    title: 'Show or hide sidebar',
    label: (ctx) => (ctx.sidebarHidden ? 'Show sidebar' : 'Hide sidebar'),
    runsIn: 'window',
    shortcut: 'Command+\\',
    // The small window has no sidebar.
    when: (ctx) => ctx.expanded,
  },
  {
    id: 'toggle-pinned',
    title: 'Pin or unpin window',
    label: (ctx) => (ctx.pinned ? 'Unpin window' : 'Pin window'),
    runsIn: 'main',
  },
  { id: 'hide-window', title: 'Hide window', runsIn: 'main', shortcut: 'Command+W' },
  { id: 'open-settings', title: 'Settings', runsIn: 'window', shortcut: 'Command+,' },
  { id: 'show-shortcuts', title: 'Keyboard shortcuts…', runsIn: 'window', shortcut: 'Command+/' },
  {
    id: 'choose-appearance',
    title: 'Appearance…',
    label: (ctx) => `Appearance: ${APPEARANCE_NAMES[ctx.appearance]}`,
    runsIn: 'window',
  },
  {
    id: 'add-api-key',
    title: 'Add API key…',
    runsIn: 'window',
    when: (ctx) => ctx.providers.some((p) => p.auth === 'api-key' && !p.connected),
  },
  {
    id: 'connect-claude-code',
    title: 'Connect Claude Code',
    runsIn: 'window',
    when: (ctx) => ctx.providers.some((p) => p.id === 'claude-code' && !p.connected),
  },
  {
    id: 'refresh-models',
    title: 'Refresh models',
    runsIn: 'window',
    when: (ctx) => ctx.providers.some((p) => p.connected),
  },
  { id: 'open-data-folder', title: 'Open data folder', runsIn: 'main' },
  { id: 'copy-diagnostics', title: 'Copy diagnostics', runsIn: 'main' },
  {
    id: 'paste-last-reply',
    title: 'Paste last reply into previous app',
    runsIn: 'window',
    shortcut: 'Command+Enter',
    when: (ctx) => !!ctx.lastReply,
  },
  {
    id: 'copy-last-reply',
    title: 'Copy last reply',
    runsIn: 'window',
    shortcut: 'Shift+Command+C',
    when: (ctx) => !!ctx.lastReply,
  },
  {
    id: 'copy-last-code-block',
    title: 'Copy last code block',
    runsIn: 'window',
    when: (ctx) => !!ctx.lastReply && lastCodeBlock(ctx.lastReply) !== null,
  },
  {
    id: 'copy-chat-markdown',
    title: 'Copy chat as Markdown',
    runsIn: 'window',
    when: (ctx) => !!ctx.chat && hasMessages(ctx),
  },
  {
    id: 'export-chat',
    title: 'Export chat…',
    runsIn: 'window',
    when: (ctx) => !!ctx.chat && hasMessages(ctx),
  },
  {
    id: 'open-in-editor',
    title: 'Open chat in editor',
    label: (ctx) => (ctx.editor === 'default' ? 'Open chat in editor' : `Open chat in ${EDITORS[ctx.editor].name}`),
    runsIn: 'window',
    when: (ctx) => !!ctx.chat && hasMessages(ctx),
  },
  {
    id: 'regenerate-reply',
    title: 'Regenerate reply',
    label: (ctx) => (rerunnableReply(ctx)?.status === 'error' ? 'Retry reply' : 'Regenerate reply'),
    runsIn: 'window',
    shortcut: 'Command+R',
    when: (ctx) => !!rerunnableReply(ctx),
  },
  {
    id: 'continue-reply',
    title: 'Continue reply',
    runsIn: 'window',
    when: (ctx) => {
      const reply = rerunnableReply(ctx)
      return reply?.finishReason === 'length' && reply.status !== 'error'
    },
  },
  {
    id: 'edit-last-message',
    title: 'Edit last message',
    runsIn: 'window',
    when: (ctx) => !!ctx.chat && !ctx.busy && ctx.messages.some((m) => m.role === 'user'),
  },
  {
    id: 'select-previous-message',
    title: 'Select previous message',
    runsIn: 'window',
    shortcut: 'Alt+Up',
    when: hasMessages,
    inPalette: false,
  },
  {
    id: 'select-next-message',
    title: 'Select next message',
    runsIn: 'window',
    shortcut: 'Alt+Down',
    when: (ctx) => ctx.messageSelected,
    inPalette: false,
  },
  {
    id: 'find-in-chat',
    title: 'Find in chat',
    runsIn: 'window',
    shortcut: 'Command+F',
    when: (ctx) => !!ctx.chat && hasMessages(ctx),
  },
  { id: 'rename-chat', title: 'Rename chat…', runsIn: 'window', when: (ctx) => !!ctx.chat },
  { id: 'archive-chat', title: 'Archive chat', runsIn: 'window', when: (ctx) => !!ctx.chat && !ctx.chat.archivedAt },
  { id: 'unarchive-chat', title: 'Unarchive chat', runsIn: 'window', when: (ctx) => !!ctx.chat?.archivedAt },
  {
    id: 'delete-chat',
    title: 'Delete chat',
    runsIn: 'window',
    shortcut: 'Command+Backspace',
    when: (ctx) => !!ctx.chat,
  },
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
