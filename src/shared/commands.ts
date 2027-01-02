import { providerKind } from './accounts'
import type { AttachOffer } from './came-from'
import { canCompact } from './compaction'
import { EDITORS, type EditorId } from './editors'
import { harnessModeName } from './harness-mode'
import { folderName } from './folders'
import { pickKey } from './frecency'
import { fuzzySort, startsWords } from './fuzzy'
import { lastCodeBlock } from './markdown'
import { messageActions } from './message-actions'
import { projectName } from './projects'
import { bookmarkedChats, sidebarOrder } from './recent-chats'
import type { WorkingHarness } from './review'
import { THEMES } from './themes'
import type { NudgeDirection } from './window-move'
import { DENSITY_NAMES, MESSAGE_FONT_NAMES, type Density, type MessageFont } from './appearance'
import type {
  Appearance,
  Chat,
  ClickAwayChoice,
  HarnessMode,
  Message,
  ModelInfo,
  ModelRef,
  Project,
  ProviderInfo,
  ProviderLogo,
  WindowOpens,
} from './types'

/** What a command can know about the app when deciding whether it applies, and what it's called. */
export interface CommandContext {
  /** What fills the window: the chat, or a view over it. */
  view: 'chat' | 'settings' | 'inspector' | 'usage' | 'tool-log'
  /** The chat on screen, or null for a new one or while Settings covers it. */
  chat: Chat | null
  /** The chat on screen's messages, or none. */
  messages: Message[]
  /** A message picked with ⌥↑ or ⌥↓, so C, E, R, P, O and B act on it. */
  messageSelected: boolean
  /** A reply or a summary is running in the chat. */
  busy: boolean
  /** The chat on screen waits on something outside it, a merge (shared/waiting.ts): Stop waiting. */
  waiting?: boolean
  /**
   * The text of the reply to your latest message, or null (none yet, or no text). For a structured
   * reply that fits, its JSON.
   */
  lastReply: string | null
  /** For a structured reply that fits, its card as text, which the plain-text versions use. Else null. */
  lastReplyCard: string | null
  /** The header's provider and model, or null while Settings covers the chat. */
  providerName: string | null
  /** That provider's logo (12.8), for ⌘K's Provider and Model rows (12.19). */
  providerLogo: ProviderLogo | null
  modelName: string | null
  /** The model the chat had before its current one, while it can switch back to it. */
  previousModel: ModelInfo | null
  /** The models you starred, in order, for ⌥⌘1 to ⌥⌘9: Settings' own list, so it stays the same object. */
  starred: readonly ModelRef[]
  /** Every model the connected providers have, the ones the pickers leave out too (7.24). */
  models: ModelInfo[]
  /** The folder the chat on screen is linked to (8.1), or a new chat's, as a full path. */
  folder: string | null
  /** Claude Code or Codex, where one works in that folder (9.12); null for a chat model. */
  harness: WorkingHarness
  /** The project that folder is in (8.6), or null. */
  project: (Pick<Project, 'id' | 'name' | 'folder'> & Partial<Pick<Project, 'worktrees'>>) | null
  /** How many projects you've made. */
  projects: number
  /** Some chat is linked to a folder, so there are chats to list by folder (8.7). */
  folderChats: boolean
  /** How many chats link the chat on screen in (8.4). */
  linkedFrom: number
  /** The composer has text or an attachment in it. */
  drafted: boolean
  /**
   * The modes the mode chip offers (Claude Code or Codex working in a project, or Claude Code's
   * plain chat), or null where it doesn't show; and the one it shows.
   */
  harnessModes: readonly HarnessMode[] | null
  harnessMode: HarnessMode | null
  /** The newest reply that changed files in the project (9.16), while its changes aren't undone. */
  latestChanges: string | null
  /** Your next messages go to a second model too, side by side (6.9). */
  alongside: boolean
  /** A message is waiting for the chat's reply to finish. */
  queued: boolean
  /** Record requests is on, for the inspector. */
  recording: boolean
  /** The chat's finished reply is meant to replace text selected in another app (⌃⌥A). */
  replacing: boolean
  /**
   * The message whose branches ⌘K's Previous and Next branch move between: the selected one if it
   * has others, else the last on screen that does. Null when the chat has no branches. The store's
   * own message, so ⌘K's shallow comparison sees it unchanged.
   */
  branched: Message | null
  /** The message ⌘K's Bookmark message marks (11.12): the selected one, else the last reply. */
  bookmarkable: Message | null
  /** The chat's thinking level, or null when its model can't think (or Settings covers it). */
  thinkingName: string | null
  /** The chat's persona, or null for none. */
  personaName: string | null
  /** How many personas you've made (Settings → Personas). */
  personas: number
  /** How many pins the chat on screen has. */
  pinCount: number
  /** Whether what you copy is kept (10.3). */
  clipboardHistory: boolean
  /** The app you came from, when all it offers is its name (appOnly), else null. */
  cameFromApp: string | null
  /** What ⌘K can attach from the app you came from, its tab or Finder's files, else null. */
  cameFromOffer: AttachOffer | null
  /** The chat on screen is temporary (7.2), sent yet or not. */
  temporary: boolean
  expanded: boolean
  pinned: boolean
  /** What clicking away does to the window at its size now: stay on top, go behind or hide. */
  clickAway: ClickAwayChoice
  /** No chat list shows: you hid the expanded window's, or the small window's isn't open. */
  sidebarHidden: boolean
  /** Every chat, archived ones too, most recently active first. */
  chats: Chat[]
  /** The names of the chats Back and Forward go to (11.9), "New chat" for a new one, or null. */
  backTo: string | null
  forwardTo: string | null
  /** The chat below the open one in the sidebar, and the one above (11.6), or null at an end. */
  chatBelow: string | null
  chatAbove: string | null
  /** The newest chat with a reply you haven't seen, apart from this one. */
  nextUnreadChatId: string | null
  /**
   * How many chats have a reply or a summary running, or wait on something outside (a merge,
   * another chat, a timer): the Running page's.
   */
  runningChats: number
  /** The chat you deleted last in this session, while it can still come back. */
  deletedChat: Chat | null
  /** How many prompts you've saved (Settings → Saved prompts). */
  savedPrompts: number
  providers: ProviderInfo[]
  /** Local-only mode is on (7.6). */
  localOnly: boolean
  /** Whether the chat may search the web (9.4), or null where its provider has no search or Local only is on. */
  webSearch: boolean | null
  appearance: Appearance
  /** The chosen theme's name, a built-in one or one of yours. */
  themeName: string
  windowOpens: WindowOpens
  textSize: number
  messageFont: MessageFont
  density: Density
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
  /**
   * Why it doesn't apply, when that helps, in a few words: "needs a longer chat". ⌘K shows it on
   * the command, dimmed, once you search for it, rather than leaving it out. Null for no row.
   */
  why?: (ctx: CommandContext) => string | null
  /** Other words that find it in ⌘K: "dark" and "theme" for Appearance. A word belongs to one command. */
  aliases?: readonly string[]
  /** False for commands ⌘K shouldn't list, like opening ⌘K. */
  inPalette?: false
  /**
   * Holding its shortcut runs it again and again, for commands that move through a list (⌃Tab,
   * ⌥↑) or move the window (⌃⌘←).
   */
  repeats?: true
  /**
   * False for commands that only make sense from outside the window, like showing it or reading
   * another app's selection: Settings offers no shortcut for them inside it, and the window
   * won't run them (picking one on ⌘K's shortcuts page does nothing).
   */
  inWindow?: false
}

export const APPEARANCE_NAMES: Record<Appearance, string> = { system: 'System', light: 'Light', dark: 'Dark' }

/** Where the window opens from a hotkey (12.17), as Settings and ⌘K say it. */
export const WINDOW_OPENS_NAMES: Record<WindowOpens, string> = {
  cursor: 'At the cursor',
  last: 'Where you left it',
  centre: 'Centred',
  tray: 'Under the menu bar icon',
}

/**
 * Pinning only changes something when clicking away would send the window behind or hide it. Set
 * to Stay on top it already stays, so there's no pin to offer (Liam), unless it's pinned and can be
 * unpinned.
 */
export const pinHelps = (ctx: Pick<CommandContext, 'pinned' | 'clickAway'>): boolean =>
  ctx.pinned || ctx.clickAway !== 'keep'

const hasMessages = (ctx: CommandContext): boolean => ctx.messages.some((m) => m.role !== 'summary')
/** The mode after the chip's one, round to the first again (Next mode, ⌥⇧⇥). */
export const nextHarnessMode = (ctx: Pick<CommandContext, 'harnessModes' | 'harnessMode'>): HarnessMode | null => {
  const modes = ctx.harnessModes
  if (!modes?.length) return null
  return modes[(modes.indexOf(ctx.harnessMode ?? modes[0]!) + 1) % modes.length]!
}

/** A mode of the chip's, as a command, so ⌘K and the keyboard can change it too (/mode, /plan). */
const modeCommand = <M extends HarnessMode>(mode: M, aliases: readonly string[]) =>
  ({
    id: `mode-${mode}`,
    title: `Mode: ${harnessModeName(mode)}`,
    runsIn: 'window',
    when: (ctx: CommandContext) => !!ctx.harnessModes?.includes(mode) && ctx.harnessMode !== mode,
    why: (ctx: CommandContext) =>
      !ctx.harnessModes
        ? 'needs Claude Code or Codex in a project'
        : ctx.harnessMode === mode
          ? 'already in that mode'
          : 'needs a project',
    aliases,
  }) as const

/** Why the newest changes can't be reviewed or undone right now. */
const noChanges = (ctx: CommandContext): string =>
  ctx.busy ? 'wait for the reply to finish' : 'no changes in this chat yet'

/** A chat on screen with something in it to copy, export or find. */
const chatHasMessages = (ctx: CommandContext): boolean => !!ctx.chat && hasMessages(ctx)
/** The chat's last message, when it's a reply that can be rerun (shared/message-actions.ts). */
const rerunnableReply = (ctx: CommandContext): Message | null => {
  const last = ctx.messages.length - 1
  return ctx.chat && messageActions(ctx.messages, last, ctx.busy).canRegenerate ? ctx.messages[last]! : null
}
/** Your last message can be edited right now. */
const canEditLast = (ctx: CommandContext): boolean =>
  !!ctx.chat &&
  messageActions(
    ctx.messages,
    ctx.messages.findLastIndex((m) => m.role === 'user'),
    ctx.busy,
  ).canEdit

/** The last reply has text and has finished, so pasting it won't paste half of it. */
const canPasteLastReply = (ctx: CommandContext): boolean => !!ctx.lastReply && !ctx.busy

/** Why there's no reply to copy or paste. */
const noReply = (ctx: CommandContext): string => (ctx.busy ? 'wait for the reply to finish' : 'no reply yet')
/** Why there's no code block to copy or paste. */
const noCode = (ctx: CommandContext): string =>
  ctx.lastReply && !ctx.busy ? 'the last reply has no code' : noReply(ctx)
/** Why a command for the chat's messages doesn't apply: a new chat has none. */
const noMessages = (): string => 'no messages yet'

/** The chats in the sidebar, in its order: newest first. */
export const listedChats = (ctx: CommandContext): Chat[] => sidebarOrder(ctx.chats)
/** The bookmarked chats, in the order you put them in Bookmarks (⌘B). */
export const bookmarkedChatsOf = (ctx: CommandContext): Chat[] => bookmarkedChats(ctx.chats)
/** Somewhere ⌃Tab can go: a chat in the sidebar other than this one. */
const canSwitchChat = (ctx: CommandContext): boolean => listedChats(ctx).some((c) => c.id !== ctx.chat?.id)

export const CHAT_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const
export type GoToChatId = `go-to-chat-${(typeof CHAT_NUMBERS)[number]}`

/**
 * ⌘1 to ⌘9 open the first nine bookmarked chats, in Bookmarks' order (⌘B), so each keeps meaning
 * the same chat however you chat. Not the newest when there are fewer: those move as you chat.
 */
const goToChat = <N extends (typeof CHAT_NUMBERS)[number]>(n: N) =>
  ({
    id: `go-to-chat-${n}`,
    title: `Go to bookmarked chat ${n}`,
    runsIn: 'window',
    shortcut: `Command+${n}`,
    when: (ctx: CommandContext) => !!bookmarkedChatsOf(ctx)[n - 1],
    inPalette: false,
  }) as const

export type StarredModelId = `starred-model-${(typeof CHAT_NUMBERS)[number]}`

/**
 * The commands that come in nines, keyed 1 to 9 on one set of modifiers, which Settings and the
 * shortcut list show as one row ("Go to bookmarked chat 1–9").
 */
export const NUMBERED_COMMANDS = {
  'go-to-chat': 'Go to bookmarked chat',
  'starred-model': 'Starred model',
} as const
export type NumberedFamily = keyof typeof NUMBERED_COMMANDS

/**
 * The model you starred `n`th (Liam: "Starred models"), while its provider is connected and has it
 * (in your list or not), or null. The chat's own provider doesn't matter: it switches to the starred one's.
 */
export function starredModel(
  ctx: Pick<CommandContext, 'starred' | 'providers' | 'models'>,
  n: number,
): ModelInfo | null {
  const ref = ctx.starred[n - 1]
  if (!ref || !ctx.providers.some((p) => p.id === ref.providerId && p.connected)) return null
  return ctx.models.find((m) => m.providerId === ref.providerId && m.modelId === ref.modelId) ?? null
}

/** ⌥⌘1 to ⌥⌘9 switch the chat to the models you starred, in the order you starred them. */
const starred = <N extends (typeof CHAT_NUMBERS)[number]>(n: N) =>
  ({
    id: `starred-model-${n}`,
    title: `Starred model ${n}`,
    runsIn: 'window',
    shortcut: `Alt+Command+${n}`,
    // Starred but gone (its key removed) still applies, so the keys say why and offer Unstar.
    when: (ctx: CommandContext) => !!ctx.providerName && !!ctx.starred[n - 1],
    inPalette: false,
  }) as const

const ARROW_KEYS = { left: 'Left', right: 'Right', up: 'Up', down: 'Down' } as const

/**
 * ⌃⌘ and an arrow move the window a little, held to keep it going (Liam). The steps are in ⌘K too,
 * beside "Move window…".
 */
const moveWindow = <D extends NudgeDirection>(direction: D) =>
  ({
    id: `move-window-${direction}`,
    title: `Move window ${direction}`,
    runsIn: 'main',
    shortcut: `Control+Command+${ARROW_KEYS[direction]}`,
    repeats: true,
  }) as const

/**
 * ⌃⇧⌘ and an arrow jump to the next of the screen's nine places that way: the corners, the middle
 * of each edge and the centre, as "Move window…" offers (Liam: "snap it to certain areas"), past
 * the middle when the window is over half the screen that way. The keys were a 100 pt nudge's,
 * dropped for this (Liam), and ⌥⌃⌘ before that, which another app on his Mac took. Not held: a
 * held key would race across the screens.
 */
const snapWindow = <D extends NudgeDirection>(direction: D) =>
  ({
    id: `snap-window-${direction}`,
    title: `Snap window ${direction}`,
    runsIn: 'main',
    shortcut: `Control+Shift+Command+${ARROW_KEYS[direction]}`,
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
    // Inside the window it could only hide it, which ⌘W already does.
    inWindow: false,
  },
  {
    id: 'focus-window',
    title: 'Focus pockagent',
    runsIn: 'main',
    // Back to the window from another app without hiding it, as ⌃⌥Space would once it's in view.
    globalShortcut: 'Control+Alt+F',
    inPalette: false,
    inWindow: false,
  },
  { id: 'open-palette', title: 'Command palette', runsIn: 'window', shortcut: 'Command+K', inPalette: false },
  {
    id: 'choose-provider',
    title: 'Choose provider…',
    label: (ctx) => `Provider: ${ctx.providerName}`,
    runsIn: 'window',
    when: (ctx) => !!ctx.providerName,
  },
  {
    id: 'choose-model',
    title: 'Choose model…',
    label: (ctx) => `Model: ${ctx.modelName}`,
    runsIn: 'window',
    // Not ⌘M, Minimize in most Mac apps (Liam, 21 December 2026).
    shortcut: 'Shift+Command+M',
    when: (ctx) => !!ctx.providerName,
    aliases: ['llm', 'switch model'],
  },
  {
    id: 'previous-model',
    title: 'Previous model',
    label: (ctx) => `Previous model: ${ctx.previousModel?.name}`,
    runsIn: 'window',
    shortcut: 'Control+Command+M',
    when: (ctx) => !!ctx.previousModel,
    why: (ctx) => (ctx.providerName ? 'no earlier model in this chat' : null),
  },
  {
    id: 'choose-persona',
    title: 'Choose persona…',
    label: (ctx) => `Persona: ${ctx.personaName ?? 'None'}`,
    runsIn: 'window',
    when: (ctx) => !!ctx.providerName && ctx.personas > 0,
    why: (ctx) => (ctx.providerName ? 'make one in Settings → Personas' : null),
    aliases: ['character', 'role'],
  },
  {
    id: 'side-by-side',
    title: 'Side by side with…',
    runsIn: 'window',
    when: (ctx) => !!ctx.providerName,
    aliases: ['compare', 'versus'],
  },
  { id: 'stop-side-by-side', title: 'Stop side by side', runsIn: 'window', when: (ctx) => ctx.alongside },
  {
    id: 'choose-thinking',
    title: 'Choose thinking level…',
    label: (ctx) => `Thinking: ${ctx.thinkingName}`,
    runsIn: 'window',
    when: (ctx) => !!ctx.thinkingName,
    why: (ctx) => (ctx.providerName ? 'this model doesn’t think first' : null),
    aliases: ['reasoning', 'effort', 'think harder'],
  },
  {
    id: 'new-chat',
    title: 'New chat',
    runsIn: 'window',
    shortcut: 'Command+N',
    // Only two keys work from any app unless you add more (Liam): ⌃⌥Space then ⌘N is a new chat.
    globalShortcut: '',
    // Not "start over": that's Start over in a new chat, which keeps the chat's settings.
    aliases: ['blank', 'fresh'],
  },
  // Kept in memory and gone once you leave it (7.2). In one, it takes you back out (Liam).
  {
    id: 'new-temporary-chat',
    title: 'New temporary chat',
    label: (ctx) => (ctx.temporary ? 'Leave temporary chat' : 'New temporary chat'),
    runsIn: 'window',
    shortcut: 'Shift+Command+N',
  },
  {
    id: 'keep-chat',
    title: 'Keep this chat',
    runsIn: 'window',
    when: (ctx) => !!ctx.chat?.temporary,
    why: () => 'only in a temporary chat',
  },
  { id: 'open-chat', title: 'Open chat…', runsIn: 'window', aliases: ['switch chat', 'history', 'go to chat'] },
  {
    id: 'cycle-chats',
    title: 'Cycle recent chats',
    runsIn: 'window',
    shortcut: 'Control+Tab',
    when: canSwitchChat,
    inPalette: false,
    repeats: true,
  },
  {
    id: 'cycle-chats-back',
    title: 'Cycle recent chats backwards',
    runsIn: 'window',
    shortcut: 'Control+Shift+Tab',
    when: canSwitchChat,
    inPalette: false,
    repeats: true,
  },
  ...CHAT_NUMBERS.map(goToChat),
  ...CHAT_NUMBERS.map(starred),
  // Down and up the sidebar (11.6), where ⌃Tab goes by use. ⌥↓ and ⌥↑ do the same for messages.
  {
    id: 'next-chat',
    title: 'Next chat in the sidebar',
    runsIn: 'window',
    shortcut: 'Alt+Command+Down',
    when: (ctx) => !!ctx.chatBelow,
    inPalette: false,
    repeats: true,
  },
  {
    id: 'previous-chat',
    title: 'Previous chat in the sidebar',
    runsIn: 'window',
    shortcut: 'Alt+Command+Up',
    when: (ctx) => !!ctx.chatAbove,
    inPalette: false,
    repeats: true,
  },
  {
    id: 'next-unread-chat',
    title: 'Next unread chat',
    runsIn: 'window',
    when: (ctx) => !!ctx.nextUnreadChatId,
    why: () => 'no unread replies',
  },
  {
    id: 'running-chats',
    title: 'Running…',
    label: (ctx) => `Running (${ctx.runningChats})…`,
    aliases: ['running chats', 'workers', 'background', 'waiting'],
    runsIn: 'window',
    when: (ctx) => ctx.runningChats > 0,
    why: () => 'nothing running',
  },
  {
    id: 'reopen-deleted-chat',
    title: 'Reopen deleted chat',
    label: (ctx) => `Reopen “${ctx.deletedChat?.title}”`,
    runsIn: 'window',
    when: (ctx) => !!ctx.deletedChat,
    why: () => 'nothing deleted since pockagent opened',
  },
  {
    id: 'toggle-expanded',
    title: 'Expand or collapse window',
    label: (ctx) => (ctx.expanded ? 'Collapse window' : 'Expand window'),
    runsIn: 'main',
    shortcut: 'Shift+Command+E',
    aliases: ['bigger', 'larger', 'maximise', 'maximize', 'fullscreen'],
  },
  // The window's size from the keyboard (12.17). ⌥⌘= and ⌥⌘− are macOS Zoom's, when it's on.
  {
    id: 'grow-window',
    title: 'Make window bigger',
    runsIn: 'main',
    shortcut: 'Control+Command+=',
    aliases: ['grow', 'enlarge'],
  },
  {
    id: 'shrink-window',
    title: 'Make window smaller',
    runsIn: 'main',
    shortcut: 'Control+Command+-',
    aliases: ['reduce window'],
  },
  {
    id: 'choose-window-size',
    title: 'Window size…',
    runsIn: 'window',
    aliases: ['resize', 'small', 'medium', 'large'],
  },
  {
    id: 'choose-window-place',
    title: 'Move window…',
    runsIn: 'window',
    aliases: ['snap', 'corner', 'edge', 'nudge'],
  },
  moveWindow('left'),
  moveWindow('right'),
  moveWindow('up'),
  moveWindow('down'),
  snapWindow('left'),
  snapWindow('right'),
  snapWindow('up'),
  snapWindow('down'),
  {
    id: 'choose-window-opens',
    title: 'Window opens…',
    label: (ctx) => `Window opens: ${WINDOW_OPENS_NAMES[ctx.windowOpens]}`,
    runsIn: 'window',
    aliases: ['position', 'where it opens', 'cursor', 'centre', 'center', 'menu bar'],
  },
  {
    id: 'toggle-sidebar',
    title: 'Show or hide sidebar',
    label: (ctx) => (ctx.sidebarHidden ? 'Show sidebar' : 'Hide sidebar'),
    runsIn: 'window',
    shortcut: 'Command+\\',
    // In the small window it shows the chat list as a modal (Liam).
    aliases: ['chat list', 'chats panel', 'left panel'],
  },
  {
    id: 'toggle-pinned',
    title: 'Pin or unpin window',
    label: (ctx) => (ctx.pinned ? 'Unpin window' : 'Pin window'),
    runsIn: 'main',
    // Liam's list: pinning keeps it on top while you work elsewhere, so a key for it.
    shortcut: 'Alt+Command+P',
    aliases: ['always on top', 'keep open'],
    when: pinHelps,
    why: () => 'the window already stays on top when you click away',
  },
  {
    id: 'hide-window',
    title: 'Hide window',
    runsIn: 'main',
    shortcut: 'Command+W',
    aliases: ['close window', 'dismiss'],
  },
  {
    id: 'open-settings',
    title: 'Settings…',
    // Its keys again go back, so ⌘, opens and closes Settings.
    label: (ctx) => (ctx.view === 'settings' ? 'Close Settings' : 'Settings…'),
    runsIn: 'window',
    shortcut: 'Command+,',
    aliases: ['preferences', 'options', 'config'],
  },
  // Back closes a view over the chat first (Settings, Usage, the inspector), then goes back through
  // the chats you've opened (11.9). It kept its first ID, so keys you gave it still work.
  {
    id: 'back-to-chat',
    title: 'Back',
    label: (ctx) => (ctx.view !== 'chat' ? 'Back to chat' : `Back to “${ctx.backTo}”`),
    runsIn: 'window',
    shortcut: 'Command+[',
    when: (ctx) => ctx.view !== 'chat' || ctx.backTo !== null,
    aliases: ['go back'],
  },
  {
    id: 'go-forward',
    title: 'Forward',
    label: (ctx) => `Forward to “${ctx.forwardTo}”`,
    runsIn: 'window',
    shortcut: 'Command+]',
    when: (ctx) => ctx.view === 'chat' && ctx.forwardTo !== null,
  },
  {
    id: 'show-shortcuts',
    title: 'Keyboard shortcuts…',
    runsIn: 'window',
    shortcut: 'Command+/',
    aliases: ['hotkeys', 'keybindings', 'cheat sheet'],
  },
  {
    id: 'show-welcome',
    title: 'Show welcome',
    runsIn: 'window',
    aliases: ['onboarding', 'get started', 'first run', 'tour'],
  },
  { id: 'show-recovery-code', title: 'Recovery code…', runsIn: 'window', aliases: ['backup code', 'password'] },
  { id: 'new-recovery-code', title: 'New recovery code…', runsIn: 'window' },
  {
    id: 'toggle-local-only',
    title: 'Turn local only on',
    label: (ctx) => (ctx.localOnly ? 'Turn local only off' : 'Turn local only on'),
    runsIn: 'window',
    aliases: ['offline', 'airplane', 'no internet'],
  },
  {
    id: 'choose-appearance',
    title: 'Appearance…',
    label: (ctx) => `Appearance: ${APPEARANCE_NAMES[ctx.appearance]}`,
    runsIn: 'window',
    aliases: ['dark', 'light', 'night mode'],
  },
  // Text size (12.18): the type grows, not the page as zoom would.
  {
    id: 'text-bigger',
    title: 'Bigger text',
    runsIn: 'window',
    shortcut: 'Command+=',
    aliases: ['zoom in', 'larger text', 'font size'],
  },
  { id: 'text-smaller', title: 'Smaller text', runsIn: 'window', shortcut: 'Command+-', aliases: ['zoom out'] },
  {
    id: 'text-reset',
    title: 'Actual text size',
    runsIn: 'window',
    shortcut: 'Command+0',
    when: (ctx) => ctx.textSize !== 100,
    aliases: ['reset zoom', 'default text size'],
  },
  {
    id: 'choose-message-font',
    title: 'Message font…',
    label: (ctx) => `Message font: ${MESSAGE_FONT_NAMES[ctx.messageFont]}`,
    runsIn: 'window',
    aliases: ['serif', 'rounded', 'typeface'],
  },
  {
    id: 'choose-density',
    title: 'Density…',
    label: (ctx) => `Density: ${DENSITY_NAMES[ctx.density]}`,
    runsIn: 'window',
    aliases: ['compact', 'comfortable', 'spacing'],
  },
  {
    id: 'choose-theme',
    title: 'Theme…',
    label: (ctx) => `Theme: ${ctx.themeName}`,
    runsIn: 'window',
    // Every theme's name but pockagent's own, which would find everything.
    aliases: ['colours', 'colors', ...THEMES.filter((t) => t.id !== 'pockagent').map((t) => t.id)],
  },
  {
    id: 'add-api-key',
    title: 'Add API key…',
    runsIn: 'window',
    // Always, now a provider with a key can take another (8.16a).
    when: (ctx) => ctx.providers.some((p) => p.auth === 'api-key'),
    aliases: ['token', 'credentials', 'sign in', 'account', 'work key'],
  },
  {
    id: 'connect-claude-code',
    title: 'Connect Claude Code',
    runsIn: 'window',
    when: (ctx) => ctx.providers.some((p) => providerKind(p.id) === 'claude-code' && !p.connected),
  },
  {
    id: 'clear-starred-models',
    title: 'Clear starred models',
    runsIn: 'window',
    when: (ctx) => ctx.starred.length > 0,
    aliases: ['unstar', 'favourite models', 'favorite models'],
  },
  {
    id: 'refresh-models',
    title: 'Refresh models',
    runsIn: 'window',
    when: (ctx) => ctx.providers.some((p) => p.connected),
    aliases: ['reload models', 'update models'],
  },
  { id: 'open-data-folder', title: 'Open data folder', runsIn: 'main' },
  { id: 'copy-diagnostics', title: 'Copy diagnostics', runsIn: 'main' },
  { id: 'report-problem', title: 'Report a problem', runsIn: 'main', aliases: ['bug', 'crash', 'feedback', 'issue'] },
  { id: 'open-inspector', title: 'Open inspector', runsIn: 'window', aliases: ['debug', 'raw request'] },
  {
    id: 'toggle-recording',
    title: 'Turn request recording on',
    label: (ctx) => (ctx.recording ? 'Turn request recording off' : 'Turn request recording on'),
    runsIn: 'window',
    aliases: ['record requests'],
  },
  {
    id: 'quick-answer',
    title: 'Quick answer',
    runsIn: 'main',
    globalShortcut: 'Control+Alt+Q',
    // It opens the window as the compact answer view, so from inside the window it has no point.
    inPalette: false,
    inWindow: false,
  },
  {
    id: 'act-on-selection',
    title: 'Act on selected text',
    runsIn: 'main',
    // None until you set one (Liam); the menu bar menu has it. ⌘C, then ⌃⌥Space and ⌘V, gets the
    // text into a chat, but not the actions or the reply pasted back over the selection.
    globalShortcut: '',
    // It reads the selection in the app you're in, so it only makes sense from outside pockagent.
    inPalette: false,
    inWindow: false,
  },
  {
    id: 'ask-about-screenshot',
    title: 'Ask about a screenshot',
    runsIn: 'main',
    // None until you set one, as ⌃⌥A: the window's Attach screenshot does it too, and the menu bar has it.
    globalShortcut: '',
    // The window gets out of the way while you pick, so ⌘K would only be a slower shortcut.
    inPalette: false,
    inWindow: false,
  },
  {
    id: 'open-usage',
    title: 'Usage',
    runsIn: 'window',
    aliases: ['cost', 'spend', 'billing', 'tokens used', 'dashboard'],
  },
  // ⌘B, as a browser's bookmarks: the chats, messages and images you bookmarked (they took the
  // sidebar's Pinned section's place, Liam).
  {
    id: 'bookmarks',
    title: 'Bookmarks…',
    runsIn: 'window',
    shortcut: 'Command+B',
    aliases: ['bookmarked', 'find bookmark', 'pinned chats', 'favourites', 'favorites', 'starred chats'],
  },
  {
    id: 'saved-notes',
    title: 'Saved…',
    runsIn: 'window',
    aliases: ['vault', 'saved notes', 'obsidian', 'notes'],
  },
  // Your chats and setup as a zip, and one imported again (11.4).
  {
    id: 'export-everything',
    title: 'Export everything…',
    runsIn: 'window',
    aliases: ['export all chats', 'backup', 'zip', 'json', 'move to another mac'],
  },
  {
    id: 'import-chats',
    title: 'Import a pockagent export…',
    runsIn: 'window',
    aliases: ['import chats', 'restore', 'from another mac'],
  },
  {
    id: 'costly-chats',
    title: 'Costliest chats…',
    runsIn: 'window',
    aliases: ['cost by chat', 'spend by chat', 'expensive chats', 'usage by chat'],
  },
  {
    id: 'open-tool-log',
    title: 'Tool log',
    runsIn: 'window',
    aliases: ['tool runs', 'what ran', 'tool history', 'approvals log'],
  },
  { id: 'copy-last-request', title: 'Copy last request', runsIn: 'main' },
  {
    id: 'paste-last-reply',
    title: 'Paste last reply into previous app',
    runsIn: 'window',
    shortcut: 'Command+Enter',
    when: canPasteLastReply,
    why: noReply,
  },
  {
    id: 'paste-last-reply-markdown',
    title: 'Paste last reply as Markdown',
    runsIn: 'window',
    when: canPasteLastReply,
    why: noReply,
  },
  {
    id: 'paste-last-reply-plain',
    title: 'Paste last reply as plain text',
    runsIn: 'window',
    shortcut: 'Alt+Command+Enter',
    when: canPasteLastReply,
    why: noReply,
  },
  {
    id: 'paste-last-code-block',
    title: 'Paste last code block',
    runsIn: 'window',
    when: (ctx) => canPasteLastReply(ctx) && lastCodeBlock(ctx.lastReply!) !== null,
    why: noCode,
  },
  {
    id: 'copy-last-reply',
    title: 'Copy last reply',
    runsIn: 'window',
    shortcut: 'Shift+Command+C',
    when: (ctx) => !!ctx.lastReply,
    why: noReply,
  },
  // Voice (10.4): speak a message into the composer, and hear the last reply.
  { id: 'voice-input', title: 'Speak a message', runsIn: 'window', shortcut: 'Shift+Command+D' },
  {
    id: 'read-aloud',
    title: 'Read last reply aloud',
    runsIn: 'window',
    when: (ctx) => !!ctx.lastReply,
    why: noReply,
  },
  { id: 'edit-queued-message', title: 'Edit queued message', runsIn: 'window', when: (ctx) => ctx.queued },
  {
    id: 'copy-last-reply-markdown',
    title: 'Copy last reply as Markdown',
    runsIn: 'window',
    when: (ctx) => !!ctx.lastReply,
    why: noReply,
  },
  {
    id: 'copy-last-reply-plain',
    title: 'Copy last reply as plain text',
    runsIn: 'window',
    when: (ctx) => !!ctx.lastReply,
    why: noReply,
  },
  {
    id: 'copy-last-code-block',
    title: 'Copy last code block',
    runsIn: 'window',
    when: (ctx) => !!ctx.lastReply && lastCodeBlock(ctx.lastReply) !== null,
    why: noCode,
  },
  {
    id: 'copy-chat-link',
    title: 'Copy link to chat',
    runsIn: 'window',
    when: (ctx) => !!ctx.chat,
    why: () => 'open a chat first',
  },
  {
    id: 'copy-chat-markdown',
    title: 'Copy chat as Markdown',
    runsIn: 'window',
    when: chatHasMessages,
    why: noMessages,
  },
  {
    // What (a reply, from a message on, the whole chat), then where (11.10): the Export… page.
    id: 'export-chat',
    title: 'Export…',
    runsIn: 'window',
    when: chatHasMessages,
    why: noMessages,
    aliases: ['export chat', 'export reply', 'save as', 'download', 'markdown file'],
  },
  {
    id: 'open-in-editor',
    title: 'Open chat in editor',
    label: (ctx) => (ctx.editor === 'default' ? 'Open chat in editor' : `Open chat in ${EDITORS[ctx.editor].name}`),
    runsIn: 'window',
    when: chatHasMessages,
    why: noMessages,
  },
  {
    id: 'regenerate-reply',
    title: 'Regenerate reply',
    label: (ctx) => (rerunnableReply(ctx)?.status === 'error' ? 'Retry reply' : 'Regenerate reply'),
    runsIn: 'window',
    shortcut: 'Command+R',
    when: (ctx) => !!rerunnableReply(ctx),
    aliases: ['retry', 'redo', 'again'],
  },
  {
    id: 'rerun-with-model',
    title: 'Rerun with model…',
    runsIn: 'window',
    when: (ctx) => !!ctx.chat && !ctx.busy && ctx.messages.some((m) => m.role === 'assistant' && m.status !== 'error'),
  },
  {
    id: 'continue-reply',
    title: 'Continue reply',
    runsIn: 'window',
    when: (ctx) => {
      const reply = rerunnableReply(ctx)
      return reply?.finishReason === 'length' && reply.status !== 'error'
    },
    why: () => 'only for a reply that was cut off',
  },
  {
    id: 'edit-last-message',
    title: 'Edit last message',
    runsIn: 'window',
    when: canEditLast,
  },
  {
    id: 'select-previous-message',
    title: 'Select previous message',
    runsIn: 'window',
    shortcut: 'Alt+Up',
    when: hasMessages,
    inPalette: false,
    repeats: true,
  },
  {
    id: 'message-actions',
    title: 'Actions for selected message…',
    runsIn: 'window',
    when: (ctx) => ctx.messageSelected,
  },
  {
    id: 'select-next-message',
    title: 'Select next message',
    runsIn: 'window',
    shortcut: 'Alt+Down',
    when: (ctx) => ctx.messageSelected,
    inPalette: false,
    repeats: true,
  },
  { id: 'jump-to-latest', title: 'Jump to latest message', runsIn: 'window', when: chatHasMessages, why: noMessages },
  {
    id: 'find-in-chat',
    title: 'Find in chat…',
    runsIn: 'window',
    shortcut: 'Command+F',
    when: chatHasMessages,
    why: noMessages,
    aliases: ['search this chat'],
  },
  {
    id: 'search-chats',
    title: 'Search chats',
    runsIn: 'window',
    // ⌥⌘F, as in Notes and Mail; `/` too, in the sidebar, when you aren't typing (Liam's list).
    shortcut: 'Alt+Command+F',
    aliases: ['find chats', 'search sidebar'],
  },
  {
    id: 'focus-composer',
    title: 'Go to message box',
    runsIn: 'window',
    // ⌘L, as a browser's address bar: back to typing after a click took the keyboard (Liam).
    shortcut: 'Command+L',
    aliases: ['focus composer', 'text box', 'type a message'],
  },
  { id: 'chat-info', title: 'Chat info…', runsIn: 'window', when: (ctx) => !!ctx.chat },
  {
    id: 'edit-system-prompt',
    title: 'System prompt…',
    runsIn: 'window',
    aliases: ['instructions', 'custom instructions'],
  },
  { id: 'remember', title: 'Remember…', runsIn: 'window', aliases: ['memorise', 'memorize', 'fact'] },
  {
    id: 'background-task',
    title: 'Do in the background…',
    runsIn: 'window',
    aliases: ['task', 'ping me when done', 'run in background'],
  },
  {
    id: 'toggle-web-search',
    title: 'Turn web search off for this chat',
    label: (ctx) => (ctx.webSearch ? 'Turn web search off for this chat' : 'Turn web search on for this chat'),
    runsIn: 'window',
    aliases: ['internet', 'browse', 'google'],
    when: (ctx) => ctx.webSearch !== null,
    why: (ctx) =>
      ctx.localOnly
        ? 'Local only is on, so nothing searches the web.'
        : 'The chat’s provider has no web search of its own.',
  },
  {
    id: 'choose-chat-tools',
    title: 'Tools in this chat…',
    runsIn: 'window',
    aliases: ['turn tools off', 'turn tools on', 'run code', 'mcp', 'mac tools', 'read pages'],
  },
  {
    id: 'choose-model-tools',
    title: 'Tools for this model…',
    runsIn: 'window',
    aliases: ['what can this model use', 'model tools'],
  },
  {
    id: 'toggle-chat-memory',
    title: 'Leave memory out of this chat',
    label: (ctx) => (ctx.chat?.usesMemory === false ? 'Send memory with this chat' : 'Leave memory out of this chat'),
    runsIn: 'window',
    when: (ctx) => !!ctx.chat,
  },
  {
    id: 'previous-branch',
    title: 'Previous branch',
    label: (ctx) => `Previous branch (${ctx.branched!.branch!.at - 1} of ${ctx.branched!.branch!.of})`,
    runsIn: 'window',
    when: (ctx) => !ctx.busy && !!ctx.branched?.branch && ctx.branched.branch.at > 1,
    why: (ctx) => (ctx.chat ? 'no other versions here' : null),
  },
  {
    id: 'next-branch',
    title: 'Next branch',
    label: (ctx) => `Next branch (${ctx.branched!.branch!.at + 1} of ${ctx.branched!.branch!.of})`,
    runsIn: 'window',
    when: (ctx) => !ctx.busy && !!ctx.branched?.branch && ctx.branched.branch.at < ctx.branched.branch.of,
    why: (ctx) => (ctx.chat ? 'no other versions here' : null),
  },
  {
    id: 'delete-version',
    title: 'Delete this version',
    label: (ctx) => `Delete this version (${ctx.branched!.branch!.at} of ${ctx.branched!.branch!.of})`,
    runsIn: 'window',
    when: (ctx) => !ctx.busy && !!ctx.branched?.branch,
  },
  {
    id: 'bookmark-message',
    title: 'Bookmark message',
    label: (ctx) => (ctx.bookmarkable?.bookmarked ? 'Remove bookmark' : 'Bookmark message'),
    runsIn: 'window',
    when: (ctx) => !!ctx.bookmarkable,
    why: () => 'select a message with ⌥↑, or wait for a reply',
    aliases: ['save for later', 'remember this message', 'flag'],
  },
  {
    id: 'fork-chat',
    title: 'Fork from here',
    runsIn: 'window',
    when: (ctx) => !!ctx.chat && hasMessages(ctx),
    aliases: ['duplicate', 'split off'],
  },
  {
    id: 'move-to-new-chat',
    title: 'Move to a new chat',
    runsIn: 'window',
    when: (ctx) => !!ctx.chat && !ctx.busy && hasMessages(ctx),
  },
  {
    id: 'pin-note',
    title: 'Pin a note…',
    runsIn: 'window',
    when: (ctx) => !!ctx.chat,
  },
  {
    id: 'clipboard-history',
    title: 'Clipboard history…',
    runsIn: 'window',
    when: (ctx) => ctx.clipboardHistory,
    why: () => 'turn it on in Settings → Privacy',
  },
  {
    id: 'show-pins',
    title: 'Pinned…',
    label: (ctx) => `Pinned (${ctx.pinCount})…`,
    runsIn: 'window',
    when: (ctx) => ctx.pinCount > 0,
    why: (ctx) => (ctx.chat ? 'nothing pinned in this chat' : null),
  },
  // Each way to attach something to the chat on screen, together so typing "attach" lists them all.
  { id: 'attach-clipboard', title: 'Attach clipboard', runsIn: 'window' },
  { id: 'attach-file', title: 'Attach file…', runsIn: 'window', aliases: ['upload', 'add file'] },
  {
    id: 'attach-screenshot',
    title: 'Attach screenshot',
    runsIn: 'window',
    aliases: ['screen capture', 'capture screen'],
  },
  { id: 'attach-page', title: 'Attach page…', runsIn: 'window', aliases: ['url', 'website', 'link'] },
  { id: 'attach-folder', title: 'Attach folder…', runsIn: 'window' },
  // What the app you came from offers, here rather than as a chip over the composer (Liam).
  {
    id: 'attach-came-from',
    title: 'Attach from the app you came from',
    label: (ctx) => ctx.cameFromOffer?.label ?? 'Attach from the app you came from',
    runsIn: 'window',
    when: (ctx) => ctx.cameFromOffer !== null,
    aliases: ['current tab', 'browser tab', 'finder selection'],
  },
  {
    id: 'tell-came-from',
    title: 'Tell the model which app you came from',
    label: (ctx) => `Tell the model you came from ${ctx.cameFromApp}`,
    runsIn: 'window',
    when: (ctx) => ctx.cameFromApp !== null,
    aliases: ['opened from', 'where from'],
  },
  // Another chat into this one, as its summary or full text (8.4).
  {
    id: 'link-chat',
    title: 'Link a chat…',
    runsIn: 'window',
    when: (ctx) => ctx.view === 'chat',
    aliases: ['bring in chat', 'other chat', 'reference chat'],
  },
  // A new chat in the same project: new chats start with none. Before New chat linked to this
  // one, which "new chat in" matches as well.
  {
    id: 'new-chat-in-folder',
    title: 'New chat in this project',
    label: (ctx) => (!ctx.folder ? 'New chat in this project' : `New chat in ${projectName(ctx.folder, ctx.project)}`),
    runsIn: 'window',
    // On a new chat already linked to it, there's nothing new to start.
    when: (ctx) => !!ctx.folder && !!ctx.chat,
    // Linking one to a new chat wouldn't make it apply, so only a saved chat is told to.
    why: (ctx) => (ctx.chat && !ctx.folder ? 'link a project first' : null),
    aliases: ['new chat here', 'same folder', 'new chat in folder', 'same project'],
  },
  {
    id: 'new-linked-chat',
    title: 'New chat linked to this one',
    runsIn: 'window',
    // A temporary chat isn't saved, so its summary isn't copied into one that is.
    when: (ctx) => !!ctx.chat && !ctx.chat.temporary && hasMessages(ctx),
    why: (ctx) => (ctx.chat?.temporary ? 'temporary chat' : 'no messages yet'),
    aliases: ['follow up', 'continue in new chat'],
  },
  {
    id: 'linked-from',
    title: 'Chats that link here…',
    label: (ctx) => `Chats that link here (${ctx.linkedFrom})…`,
    runsIn: 'window',
    when: (ctx) => ctx.linkedFrom > 0,
    aliases: ['backlinks'],
  },
  // The chat that started this one (start_chat), while it's still there.
  {
    id: 'open-started-from',
    title: 'Open the chat it came from',
    label: (ctx) => {
      const from = ctx.chats.find((c) => c.id === ctx.chat?.startedFrom)
      return from ? `Open the chat it came from, “${from.title}”` : 'Open the chat it came from'
    },
    runsIn: 'window',
    when: (ctx) => !!ctx.chat?.startedFrom && ctx.chats.some((c) => c.id === ctx.chat!.startedFrom),
    why: (ctx) => (ctx.chat?.startedFrom ? 'that chat is gone' : null),
    aliases: ['parent chat', 'started from'],
  },
  // A few lines of a file, with their numbers (8.3).
  { id: 'link-code', title: 'Link code…', runsIn: 'window', aliases: ['attach lines', 'snippet', 'line numbers'] },
  // The chat's project (8.1): a folder, where @ paths and ! commands start. Nothing is sent. Every
  // linked folder is a project (Liam, 26 December 2026); the ids still say folder.
  {
    id: 'link-folder',
    title: 'Link project…',
    label: (ctx) => (ctx.folder ? `Project: ${projectName(ctx.folder, ctx.project)}` : 'Link project…'),
    runsIn: 'window',
    when: (ctx) => ctx.view === 'chat',
    aliases: ['link folder', 'folder', 'working directory', 'cwd', 'cd', 'repo', 'project folder'],
  },
  {
    id: 'unlink-folder',
    title: 'Unlink project',
    runsIn: 'window',
    when: (ctx) => !!ctx.folder,
    aliases: ['unlink folder'],
  },
  // The project's folder in an editor, Finder or a terminal (shared/open-in.ts), as T3 Code's Open in does.
  {
    id: 'open-folder-in',
    title: 'Open project in…',
    label: (ctx) => (ctx.folder ? `Open ${projectName(ctx.folder, ctx.project)} in…` : 'Open project in…'),
    runsIn: 'window',
    when: (ctx) => !!ctx.folder,
    why: () => 'link a project first',
    aliases: ['open in', 'reveal in finder', 'show in finder', 'open in terminal', 'open in vs code'],
  },
  {
    id: 'copy-folder-path',
    title: 'Copy project path',
    runsIn: 'window',
    when: (ctx) => !!ctx.folder,
    why: () => 'link a project first',
    aliases: ['copy path', 'copy folder path', 'pwd'],
  },
  // The linked folder's files, searched as `@` searches them, to open, attach or Quick Look (Liam).
  {
    id: 'find-file',
    title: 'Find file in project…',
    label: (ctx) => (ctx.folder ? `Find file in ${projectName(ctx.folder, ctx.project)}…` : 'Find file in project…'),
    runsIn: 'window',
    // As in VS Code, Cursor and Zed.
    shortcut: 'Command+P',
    when: (ctx) => !!ctx.folder,
    why: () => 'link a project first',
    aliases: ['open file', 'go to file', 'quick open', 'search files'],
  },
  // The folder's repo on GitHub (shared/github.ts): it, its branch and pull request, issues, Actions.
  {
    id: 'open-on-github',
    title: 'Open on GitHub…',
    runsIn: 'window',
    when: (ctx) => !!ctx.folder,
    why: () => 'link a project first',
    aliases: ['pull request', 'issues', 'remote'],
  },
  // The folder's git branch (Liam): the header's branch chip opens the first.
  {
    id: 'switch-branch',
    title: 'Switch branch…',
    runsIn: 'window',
    when: (ctx) => !!ctx.folder,
    why: () => 'link a project first',
    aliases: ['checkout', 'git switch', 'new branch', 'create branch'],
  },
  // Every branch of the folder's repo (15.4b), with who made it, its pull request and Delete.
  {
    id: 'branches',
    title: 'Branches…',
    runsIn: 'window',
    when: (ctx) => !!ctx.folder,
    why: () => 'link a project first',
    aliases: ['delete branch', 'merged branches', 'delete on github', 'remote branches', 'list branches'],
  },
  // Every worktree of the folder's repo, whoever made it (15.4), with Clean up merged.
  {
    id: 'worktrees',
    title: 'Worktrees…',
    runsIn: 'window',
    when: (ctx) => !!ctx.folder,
    why: () => 'link a project first',
    aliases: ['clean up merged', 'remove worktree', 'agents’ worktrees', 'prune', 'list worktrees'],
  },
  {
    id: 'pull-branch',
    title: 'Pull branch',
    runsIn: 'window',
    when: (ctx) => !!ctx.folder,
    why: () => 'link a project first',
    aliases: ['git pull', 'pull from origin'],
  },
  // Update branch (15.8): the branch replayed on its pull request's base's latest, and pushed.
  {
    id: 'update-branch',
    title: 'Update branch',
    runsIn: 'window',
    when: (ctx) => !!ctx.folder && !ctx.busy,
    why: (ctx) => (ctx.folder ? 'wait for the reply to finish' : 'link a project first'),
    aliases: ['rebase', 'git rebase', 'update from main', 'behind main', 'catch up'],
  },
  {
    id: 'copy-branch-name',
    title: 'Copy branch name',
    runsIn: 'window',
    when: (ctx) => !!ctx.folder,
    why: () => 'link a project first',
    aliases: ['current branch'],
  },
  // Projects (8.6): every linked folder is one; its settings (a name, instructions for every chat
  // in it, a knowledge folder) are made the first time you open them. A folder inside a project is
  // in that project, unless you make it its own.
  {
    id: 'make-project',
    title: 'Make this folder its own project…',
    label: (ctx) =>
      ctx.folder ? `Make ${folderName(ctx.folder)} its own project…` : 'Make this folder its own project…',
    runsIn: 'window',
    when: (ctx) => !!ctx.folder && !!ctx.project && ctx.project.folder !== ctx.folder,
    why: (ctx) => (ctx.folder ? null : 'link a project first'),
  },
  {
    id: 'project-settings',
    title: 'Project settings…',
    // The settings it opens: the project it's in, which for a folder inside one is that one's.
    label: (ctx) =>
      ctx.folder ? `Project settings: ${ctx.project?.name ?? folderName(ctx.folder)}` : 'Project settings…',
    runsIn: 'window',
    when: (ctx) => !!ctx.folder,
    why: () => 'link a project first',
    aliases: ['project instructions', 'make folder a project', 'make project'],
  },
  // A project's switch for its chats' own worktrees (15.1), as in its settings.
  {
    id: 'project-worktrees',
    title: 'New chats get their own worktree',
    label: (ctx) => {
      const name = ctx.folder ? (ctx.project?.name ?? folderName(ctx.folder)) : 'this project'
      return ctx.project?.worktrees?.own
        ? `New chats in ${name}: no own worktree`
        : `New chats in ${name}: own worktree`
    },
    runsIn: 'window',
    when: (ctx) => !!ctx.folder,
    why: () => 'link a project first',
    aliases: ['worktrees', 'branch per chat', 'parallel chats', 'git worktree', 'separate checkout'],
  },
  // Hands the chat to another app (8.8): Claude Code, Codex, Claude, ChatGPT, T3 Code, a terminal.
  {
    id: 'continue-on',
    title: 'Continue on…',
    runsIn: 'window',
    when: (ctx) => !!ctx.chat && ctx.messages.some((m) => m.role === 'user'),
    why: () => 'send a message first',
    aliases: ['hand off', 'handoff', 'open in claude code', 'open in codex'],
  },
  {
    id: 'chats-in-folder',
    title: 'Chats in project…',
    runsIn: 'window',
    when: (ctx) => ctx.folderChats || ctx.projects > 0,
    why: () => 'link a chat to a project first',
    aliases: ['filter chats', 'chats in folder'],
  },
  {
    id: 'new-chat-in-project',
    title: 'New chat in project…',
    runsIn: 'window',
    when: (ctx) => ctx.folderChats || ctx.projects > 0,
    why: () => 'link a chat to a project first',
  },
  // The shape the reply to the message you're writing has to fit, from your saved prompts' (6.34).
  { id: 'choose-shape', title: 'Reply shape…', runsIn: 'window' },
  {
    id: 'run-prompt',
    title: 'Run saved prompt…',
    runsIn: 'window',
    when: (ctx) => ctx.savedPrompts > 0,
    why: () => 'save one in Settings → Saved prompts',
  },
  { id: 'rename-chat', title: 'Rename chat…', runsIn: 'window', when: (ctx) => !!ctx.chat, aliases: ['title'] },
  {
    id: 'archive-chat',
    title: 'Mark chat done',
    runsIn: 'window',
    when: (ctx) => !!ctx.chat && !ctx.chat.archivedAt && !ctx.chat.temporary,
    // Its name until Liam called the section Done, so it was clear you can come back to them.
    aliases: ['archive', 'finished', 'put away', 'hide chat'],
  },
  {
    id: 'stop-waiting',
    title: 'Stop waiting',
    runsIn: 'window',
    when: (ctx) => !!ctx.waiting,
    why: () => 'the chat isn’t waiting on anything',
    aliases: ['cancel merge', 'cancel wait', 'don’t merge', 'merge when green'],
  },
  {
    id: 'unarchive-chat',
    title: 'Mark chat not done',
    runsIn: 'window',
    when: (ctx) => !!ctx.chat?.archivedAt,
    aliases: ['unarchive', 'reopen'],
  },
  {
    id: 'snooze-chat',
    title: 'Snooze chat…',
    // Says when once it's snoozed: "Snoozed until Mon, 09:00" is the unsnooze command's.
    runsIn: 'window',
    // A temporary chat is in no list, and it's gone once you leave it.
    when: (ctx) => !!ctx.chat && !ctx.chat.temporary,
    aliases: ['remind me', 'later', 'come back', 'defer', 'snooze until'],
  },
  {
    id: 'unsnooze-chat',
    title: 'Unsnooze chat',
    runsIn: 'window',
    when: (ctx) => !!ctx.chat?.snoozedUntil,
    why: () => 'the chat isn’t snoozed',
    aliases: ['wake', 'back from snooze', 'cancel snooze'],
  },
  {
    id: 'bookmark-chat',
    title: 'Bookmark chat',
    runsIn: 'window',
    // A done chat keeps a bookmark it had, but bookmarking one wouldn't show anywhere.
    when: (ctx) => !!ctx.chat && ctx.chat.pinned === null && !ctx.chat.archivedAt && !ctx.chat.temporary,
    aliases: ['pin chat', 'star', 'favourite', 'favorite', 'save chat'],
  },
  {
    id: 'remove-chat-bookmark',
    title: 'Remove chat’s bookmark',
    runsIn: 'window',
    when: (ctx) => !!ctx.chat && ctx.chat.pinned !== null,
    aliases: ['unbookmark chat', 'unpin chat'],
  },
  {
    id: 'tag-chat',
    title: 'Tag chat…',
    // Says the chat's tags once it has some: "Tags: #tax #receipts".
    label: (ctx) => (ctx.chat?.tags.length ? `Tags: ${ctx.chat.tags.map((t) => `#${t}`).join(' ')}` : 'Tag chat…'),
    runsIn: 'window',
    // A temporary chat is in no list, so a tag would show nowhere.
    when: (ctx) => !!ctx.chat && !ctx.chat.temporary,
    aliases: ['tags', 'label', 'add tag', 'untag'],
  },
  {
    id: 'delete-chat',
    title: 'Delete chat',
    runsIn: 'window',
    // No default keys: ⌘⌫ from an empty composer, out of habit after clearing a line, deleted the chat.
    when: (ctx) => !!ctx.chat,
    aliases: ['remove', 'trash', 'bin'],
  },
  {
    id: 'copy-summary',
    title: 'Copy summary of chat',
    runsIn: 'window',
    when: chatHasMessages,
  },
  {
    id: 'compact-chat',
    title: 'Compact chat',
    runsIn: 'window',
    // Only when there's something older than your latest message to summarise.
    when: (ctx) => !!ctx.chat && !ctx.busy && canCompact(ctx.messages),
    why: (ctx) => (ctx.busy ? 'wait for the reply to finish' : 'needs a longer chat'),
    aliases: ['summarise', 'summarize', 'condense', 'shrink'],
  },
  {
    id: 'stop-reply',
    title: 'Stop reply',
    runsIn: 'window',
    shortcut: 'Command+.',
    when: (ctx) => !!ctx.chat && ctx.busy,
    why: () => 'nothing running in this chat',
    aliases: ['cancel', 'abort', 'halt'],
  },
  // Text and chips, and audio still being transcribed stops, as × on its chip stops it (7.22).
  {
    id: 'clear-composer',
    title: 'Clear the composer',
    runsIn: 'window',
    when: (ctx) => ctx.view === 'chat' && ctx.drafted,
    why: () => 'nothing to clear',
    aliases: ['empty message box', 'discard draft'],
  },
  // /clear, as in Claude Code and Codex: a new chat in the same place, with nothing in the context.
  {
    id: 'start-over',
    title: 'Start over in a new chat',
    runsIn: 'window',
    when: (ctx) => ctx.view === 'chat' && !!ctx.chat && ctx.messages.length > 0,
    why: () => 'nothing in this chat to start over from',
    aliases: ['clear context', 'reset', 'fresh context'],
  },
  // The Changed row under the newest reply that changed files (9.16), as its Review and Undo do.
  {
    id: 'review-changes',
    title: 'Review changes',
    runsIn: 'window',
    when: (ctx) => !!ctx.latestChanges && !ctx.busy,
    why: noChanges,
    aliases: ['diff', 'see what changed'],
  },
  {
    id: 'undo-changes',
    title: 'Undo changes',
    runsIn: 'window',
    when: (ctx) => !!ctx.latestChanges && !ctx.busy,
    why: noChanges,
    aliases: ['revert changes', 'put the files back'],
  },
  modeCommand('ask', ['ask first']),
  modeCommand('edits', ['accept edits', 'auto edit']),
  modeCommand('plan', ['plan first', 'read only']),
  modeCommand('full', ['bypass permissions', 'yolo']),
  // ⇧⇥ in Claude Code, which moves focus backwards here.
  {
    id: 'next-mode',
    title: 'Next mode',
    label: (ctx) => {
      const next = nextHarnessMode(ctx)
      return next ? `Next mode: ${harnessModeName(next)}` : 'Next mode'
    },
    runsIn: 'window',
    shortcut: 'Alt+Shift+Tab',
    when: (ctx) => !!ctx.harnessModes,
    why: () => 'needs Claude Code or Codex in a project',
    aliases: ['cycle mode', 'switch mode'],
  },
] as const satisfies readonly CommandDefinition[]

type Commands = (typeof COMMANDS)[number]
export type CommandId = Commands['id']
export type MainCommandId = Extract<Commands, { runsIn: 'main' }>['id']
export type WindowCommandId = Extract<Commands, { runsIn: 'window' }>['id']
type PaletteCommand = Exclude<Commands, { inPalette: false }>
export type PaletteCommandId = PaletteCommand['id']

/** The commands ⌘K lists (when they apply), in order. */
export const PALETTE_COMMANDS = COMMANDS.filter((c): c is PaletteCommand => !('inPalette' in c))

/** Commands that can have a system-wide shortcut. */
export const GLOBAL_COMMANDS = COMMANDS.filter((c) => 'globalShortcut' in c)

export const findCommand = (id: string): CommandDefinition | undefined => COMMANDS.find((c) => c.id === id)

/** An ID from data (a saved shortcut, a row in a list) that names a command. */
export const isCommandId = (id: string): id is CommandId => COMMANDS.some((c) => c.id === id)

export const commandApplies = (command: CommandDefinition, ctx: CommandContext): boolean => command.when?.(ctx) ?? true

/** What ⌘K calls the command right now. */
export const commandLabel = (command: CommandDefinition, ctx: CommandContext): string =>
  command.label?.(ctx) ?? command.title

/**
 * What ⌘K calls each command it lists now, and its aliases, for telling a command's name from a
 * typed argument: "pin chat" is Bookmark chat's old name, not a note saying "chat".
 */
export const commandNames = (ctx: CommandContext): string[] =>
  PALETTE_COMMANDS.filter((c) => commandApplies(c, ctx)).flatMap((c: CommandDefinition) => [
    commandLabel(c, ctx),
    ...(c.aliases ?? []),
  ])

/**
 * The commands ⌘K lists for `query`: those that apply, the best match first. A command matches by
 * what it says now, its name and its aliases, so "choose provider" finds "Provider: Anthropic"
 * and "dark" finds Appearance. Before you type, what you've picked most lately comes first (the
 * rest keep their order); once you type, the best match does, and `picked` breaks ties.
 */
export function paletteCommands(
  ctx: CommandContext,
  query: string,
  /** How much you've picked something lately, by `pickKey` (shared/frecency.ts). */
  picked: (key: string) => number = () => 0,
): { id: PaletteCommandId; label: string; reason?: string }[] {
  const rank = (c: { id: string }): number => picked(pickKey.command(c.id))
  const applying = PALETTE_COMMANDS.filter((c) => commandApplies(c, ctx)).map((c) => ({
    id: c.id,
    label: commandLabel(c, ctx),
    words: searchWords(c, ctx),
  }))
  const shown = fuzzySort(applying, query, (c) => c.words, rank).map(({ id, label }) => ({ id, label }))
  // Only once you search for one, and with the chat on screen: in Settings, everything about the
  // chat would say the same thing. Searching means two letters or more, each word starting one of
  // its words, so "e" or "cop" doesn't fill the list with dimmed rows nobody was looking for.
  if (query.trim().length < 2 || ctx.view !== 'chat') return shown
  const unavailable = PALETTE_COMMANDS.flatMap((c) => {
    const reason = !commandApplies(c, ctx) && 'why' in c ? c.why(ctx) : null
    // Its title: a label can read what only exists while it applies, like the branch it's on.
    const words = searchWords(c)
    return reason && startsWords(query, words) ? [{ id: c.id, label: c.title, reason, words }] : []
  })
  return [
    ...shown,
    ...fuzzySort(unavailable, query, (c) => c.words).map(({ id, label, reason }) => ({ id, label, reason })),
  ]
}

/** What a command is searched by: its label now (else its name), then its name, then its aliases. */
function searchWords(c: CommandDefinition, ctx?: CommandContext): string {
  const label = ctx ? commandLabel(c, ctx) : c.title
  return [label, ...(label === c.title ? [] : [c.title]), ...(c.aliases ?? [])].join('\n')
}

/** What ⌘K suggests before you type, most pressing first, each only while it fits the moment. */
const SUGGESTIONS: [PaletteCommandId, (ctx: CommandContext) => boolean][] = [
  ['stop-reply', (ctx) => ctx.busy],
  ['regenerate-reply', (ctx) => ctx.messages.at(-1)?.status === 'error'],
  ['continue-reply', () => true],
  ['paste-last-reply', (ctx) => ctx.replacing],
  // The selected message's own: all its actions, then rerun and fork, which act on it rather
  // than the last.
  ['message-actions', () => true],
  ['rerun-with-model', (ctx) => ctx.messageSelected],
  ['fork-chat', (ctx) => ctx.messageSelected],
]

/** Up to three commands that fit the moment, for ⌘K's Suggested group before you type. */
export function suggestedCommands(ctx: CommandContext): PaletteCommandId[] {
  return SUGGESTIONS.filter(([id, fits]) => fits(ctx) && commandApplies(findCommand(id)!, ctx))
    .map(([id]) => id)
    .slice(0, 3)
}

/** Each command's default shortcut of one kind, by ID. */
export const defaultShortcuts = (kind: 'shortcut' | 'globalShortcut'): Record<string, string> =>
  Object.fromEntries(COMMANDS.flatMap((c) => (kind in c ? [[c.id, (c as CommandDefinition)[kind]!]] : [])))
