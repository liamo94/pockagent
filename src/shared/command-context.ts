import { providerKind, providerLabel } from './accounts'
import { appOnly, attachOffer, type AttachOffer, type CameFrom } from './came-from'
import { seesImages } from './capabilities'
import { structuredCopies } from './structured'
import { inFilter, type ChatFilter } from './chat-filter'
import { stepHistory, type ChatHistory } from './chat-history'
import { isBusy } from './chat-status'
import type { CommandContext } from './commands'
import type { MergeRequest } from './merges'
import { chatWait, type CarryOn } from './waiting'
import { themeName } from './custom-themes'
import { messageText } from './message-parts'
import { availableModel, modelName, sameModel } from './model-ref'
import { findPersona, personaForApp, personaSettings } from './personas'
import { projectOf } from './projects'
import { HARNESS_MODE_IDS, PLAIN_MODE_IDS } from './harness-mode'
import { filesFolder } from './worktrees'
import type { WorkingHarness } from './review'
import { canThink, levelToSend, thinkingName } from './reasoning'
import { sidebarOrder, stepDown } from './recent-chats'
import type {
  AppRef,
  Chat,
  ChatStatus,
  ClickAwayChoice,
  HarnessMode,
  Message,
  ModelInfo,
  ModelRef,
  NewChat,
  Persona,
  Pin,
  Project,
  ProviderInfo,
  ReasoningLevel,
  SavedPrompt,
  Settings,
} from './types'

/** The parts of the UI's state that commands read. The UI's store (renderer/src/lib/store.ts) has them all. */
export interface CommandState {
  view: 'chat' | 'settings' | 'inspector' | 'usage' | 'tool-log'
  /** Every chat, archived ones too, most recently active first. */
  chats: Chat[]
  /** null for a new chat that hasn't been sent yet. */
  currentChatId: string | null
  /** Messages per chat, for the chats that are loaded. */
  messages: Record<string, Message[]>
  statuses: Record<string, ChatStatus>
  /** Merge when green's requests (15.6), which a chat waits on. */
  merges?: MergeRequest[]
  /** Carry on when done's waits, which a chat waits on too. */
  carryOns?: CarryOn[]
  selectedMessageId: string | null
  /** The model picked for a new chat before its first message. */
  draftModel: ModelRef | null
  /** The new chat's model before that, for Previous model. */
  draftPreviousModel: ModelRef | null
  /** The folder a new chat is linked to before its first message (8.1). */
  draftFolder: string | null
  /** Whether Claude Code or Codex works in a new chat's folder (9.12), as its hammer says. */
  draftWorksInFolder?: boolean
  /** A new chat's Web toggle before its first message (9.4): null for the default. */
  draftWebSearch: boolean | null
  /** The chats that link each opened chat in (8.4). */
  linkedFrom: Record<string, unknown[]>
  /** A new chat's own system prompt, set before its first message. Null uses your custom instructions. */
  draftSystemPrompt: string | null
  /** The thinking level picked for a new chat before its first message. Null is Settings' level. */
  draftReasoning: ReasoningLevel | null
  /**
   * The persona picked for a new chat before its first message, or null for none. Undefined until
   * you pick, and Settings' persona for new chats fills in what you haven't set (newChatStart).
   */
  draftPersonaId: string | null | undefined
  /** The app you opened pockagent from (10.1), whose persona new chats start with (10.2). */
  cameFromApp?: AppRef | null
  /** What that app offers the composer, until it's taken or dismissed; null with the setting off. */
  cameFrom?: CameFrom | null
  /** The new chat is temporary (7.2), before its first message. */
  draftTemporary?: boolean
  personas: Persona[]
  /** Your projects (8.6). */
  projects: Project[]
  /** The project or folder the sidebar shows the chats of (8.7), or null for all. */
  chatFilter: ChatFilter | null
  /** The chats you've opened this session (11.9). */
  chatHistory: ChatHistory
  /** What's pinned to each chat that's been opened. */
  pins: Record<string, Pin[]>
  defaultModel: ModelRef | null
  /** Each provider with the models the pickers list. */
  providers: ProviderInfo[]
  /**
   * Every model the connected providers have, the ones the pickers leave out too (7.24): what to
   * look a chat's model up in, since a chat can be on one you've since unticked.
   */
  models: ModelInfo[]
  settings: Settings | null
  expanded: boolean
  pinned: boolean
  sidebarHidden: boolean
  /** The small window's chat list, open as a modal (⌘\): it has no room for the sidebar. */
  sidebarModal: boolean
  deletedChat: Chat | null
  prompts: SavedPrompt[]
  /** What's typed in each chat's composer, by chat ID ('' for a new chat), and what's attached. */
  drafts: Record<string, { text: string; attachments?: readonly unknown[] }>
  /**
   * What the mode chip shows (Claude Code or Codex in a project, or Claude Code's plain chat), set
   * by the chip itself, since only it knows the mode Default comes to; null while it doesn't show.
   */
  modeChip?: { plain: boolean; mode: HarnessMode } | null
  /** The second model each chat answers side by side with, by chat ID ('' for a new chat). */
  alongside: Record<string, ModelRef>
  /** Messages waiting for each chat's reply to finish, by chat ID. */
  queued: Record<string, unknown>
  /** Text selected in another app that a chat's reply is meant to replace (⌃⌥A), if any. */
  selection: { chatId: string | null; replaces: boolean } | null
}

const NO_MESSAGES: Message[] = []

const drafted = (draft: CommandState['drafts'][string] | undefined): boolean =>
  !!draft && (!!draft.text.trim() || !!draft.attachments?.length)

/** The newest reply whose changes to the project (9.16) are still there to review or undo. */
function latestChanges(messages: Message[]): string | null {
  const reply = messages.findLast((m) => m.parts.some((p) => p.type === 'changes'))
  return reply && !reply.parts.findLast((p) => p.type === 'changes')?.undone ? reply.id : null
}
const NO_STARS: ModelRef[] = []

/** ⌘K's offer for each came-from, so its shallow comparison sees the same one until the app changes. */
const offers = new WeakMap<CameFrom, AttachOffer | null>()
function offerFor(cameFrom: CameFrom): AttachOffer | null {
  if (!offers.has(cameFrom)) offers.set(cameFrom, attachOffer(cameFrom))
  return offers.get(cameFrom)!
}

/**
 * Whether the chat on screen (or the new one) may search the web with its provider's own search
 * (9.4), or null where it can't: no search at its provider, or local-only mode.
 */
export function webSearchOn(s: CommandState): boolean | null {
  if (!s.settings || s.settings.localOnly || !currentProvider(s)?.webSearch) return null
  const chat = currentChat(s)
  return (chat ? chat.webSearch : s.draftWebSearch) ?? s.settings.webSearch
}

/**
 * The chats ⌥⌘↓ and ⌥⌘↑ go to (11.6): one down and one up the list the sidebar shows, newest
 * first and within its project or folder. Its search doesn't count.
 */
function sidebarSteps(s: CommandState): { chatBelow: string | null; chatAbove: string | null } {
  const order = sidebarOrder(s.chats.filter((c) => inFilter(c, s.chatFilter, s.projects))).map((c) => c.id)
  return { chatBelow: stepDown(order, s.currentChatId, 1), chatAbove: stepDown(order, s.currentChatId, -1) }
}

/** What Back and Forward would open (11.9), by name. */
export function historySteps(s: Pick<CommandState, 'chatHistory' | 'chats'>): {
  backTo: string | null
  forwardTo: string | null
} {
  const name = (step: 1 | -1): string | null => {
    const next = stepHistory(s.chatHistory, step, (id) => s.chats.some((c) => c.id === id))
    if (!next) return null
    return next.chatId ? (s.chats.find((c) => c.id === next.chatId)?.title ?? null) : 'New chat'
  }
  return { backTo: name(-1), forwardTo: name(1) }
}

/** The open chat, or null for a new one. */
export const currentChat = (s: Pick<CommandState, 'chats' | 'currentChatId'>): Chat | null =>
  s.chats.find((c) => c.id === s.currentChatId) ?? null

/** What a new chat's settings are worked out from. */
type DraftState = Pick<
  CommandState,
  | 'draftModel'
  | 'draftSystemPrompt'
  | 'draftReasoning'
  | 'draftPersonaId'
  | 'cameFromApp'
  | 'personas'
  | 'providers'
  | 'models'
  | 'settings'
>

/**
 * What a new chat starts with: what you've picked for it, then what the persona for the app you came
 * from sets (10.2), or else Settings' persona for new chats, until you pick a persona (or none)
 * yourself. A model or level left null here is filled in later: the default model, and Settings' level.
 */
export function newChatStart(s: DraftState): NewChat {
  const fallback =
    s.draftPersonaId === undefined
      ? (personaForApp(s.personas, s.cameFromApp?.bundleId) ?? findPersona(s.personas, s.settings?.newChatPersona))
      : null
  const from = fallback ? personaSettings(fallback, s.models).settings : {}
  return {
    model: s.draftModel ?? from.model ?? null,
    systemPrompt: fallback ? (from.systemPrompt ?? null) : s.draftSystemPrompt,
    reasoning: s.draftReasoning ?? from.reasoning ?? null,
    personaId: fallback ? fallback.id : (s.draftPersonaId ?? null),
  }
}

/**
 * What a quick answer (⌃⌥Q, ⌃⌥S) or acting on selected text (⌃⌥A) starts with: a new chat's
 * start, with Settings' quick-answer model and level in place of its own, and `chosen` (picked in
 * the answer box for this one question) over both. Off on a model that can't turn thinking off
 * (Claude Code's 5.5 models) sends its lowest level, as a chat does (`levelToSend`).
 */
export function quickStart(
  s: DraftState & Pick<CommandState, 'defaultModel'>,
  chosen: ModelRef | null,
  images = false,
): NewChat {
  const start = newChatStart(s)
  const { model, insteadOf } = quickModelFor(s, chosen, images)
  // A model found in the list is its ModelInfo; the chat saves only which one it is.
  const ref = model && insteadOf ? { providerId: model.providerId, modelId: model.modelId } : model
  return { ...start, model: ref, reasoning: s.settings?.quickThinking ?? start.reasoning ?? null }
}

/**
 * The model a quick answer goes to, and the one it stands in for. With an image to see (⌃⌥S's
 * screenshot), Settings' quick-answer model is often a small one that can't, so the question goes
 * to the new-chat model instead, or else the first connected model that can see. A model you
 * picked for this question is kept: the screenshot goes as a line naming it. Both are references
 * the UI's store already holds, so a selector can return them.
 */
export function quickModelFor(
  s: DraftState & Pick<CommandState, 'defaultModel'>,
  chosen: ModelRef | null,
  images: boolean,
): { model: ModelRef | null; insteadOf: ModelRef | null } {
  const start = newChatStart(s)
  const setting = s.settings?.quickModel
  const model = chosen ?? (availableModel(s.models, setting) ? setting! : start.model)
  const info = availableModel(s.models, model ?? s.defaultModel)
  if (!images || chosen || !info || seesImages(info)) return { model, insteadOf: null }
  const connected = s.providers.filter((p) => p.connected).flatMap((p) => p.models)
  const fallback = availableModel(s.models, start.model ?? s.defaultModel)
  const sees = [fallback, ...connected].find((m) => m && seesImages(m))
  return sees ? { model: sees, insteadOf: info } : { model, insteadOf: null }
}

type CurrentState = Pick<CommandState, 'chats' | 'currentChatId' | 'defaultModel' | 'models'> & DraftState

/** The model the header shows: the chat's, the one picked for a new chat, or the default. */
/** What clicking away does to the window at its size now (Settings → Appearance); Stay on top until settings load. */
export const clickAwayNow = (s: Pick<CommandState, 'expanded' | 'settings'>): ClickAwayChoice =>
  (s.expanded ? s.settings?.clickAwayExpanded : s.settings?.clickAwaySmall) ?? 'keep'

export const currentModel = (s: CurrentState): ModelRef | null =>
  currentChat(s)?.model ?? newChatStart(s).model ?? s.defaultModel

/** The provider of the model the header shows. */
export const currentProvider = (s: CurrentState): ProviderInfo | null =>
  s.providers.find((p) => p.id === currentModel(s)?.providerId) ?? null

/**
 * The name of the provider of the model the header shows, "Anthropic · Work". A key you've removed
 * (8.16a) isn't in the list, but its chats still name it: "Anthropic · Work (removed)".
 */
export const currentProviderName = (s: CurrentState & Pick<CommandState, 'settings'>): string | null => {
  const model = currentModel(s)
  return model ? providerLabel(model.providerId, s.providers, s.settings?.accounts ?? {}) : null
}

/** What's known about the model the header shows: its price, limits and whether it thinks. */
export const currentModelInfo = (s: CurrentState): ModelInfo | null =>
  (currentProvider(s)?.connected && s.models.find((m) => sameModel(m, currentModel(s)))) || null

/** The folder the chat is linked to (8.1), or the one picked for a new chat. Null for none. */
export const currentFolder = (s: Pick<CommandState, 'chats' | 'currentChatId' | 'draftFolder'>): string | null => {
  const chat = currentChat(s)
  return chat ? chat.folder : s.draftFolder
}

/**
 * Where the open chat's files are: its own worktree once it's made, where a harness works in it
 * (15.1), else its folder. The branch chip and ⌘P go by it; linking and the folder chip by the folder.
 */
/**
 * The harness working in the project on screen (Claude Code, Codex: the chat's or a new chat's
 * model, with the hammer on), or null: a chat model, or no project.
 */
export const currentHarness = (
  s: CurrentState & Pick<CommandState, 'draftFolder' | 'draftWorksInFolder'>,
): WorkingHarness => {
  const chat = currentChat(s)
  const folder = chat ? chat.folder : s.draftFolder
  const works = chat ? chat.worksInFolder : (s.draftWorksInFolder ?? true)
  const kind = providerKind(currentModel(s)?.providerId ?? '')
  return folder && works && (kind === 'claude-code' || kind === 'codex') ? kind : null
}

export const currentFilesFolder = (s: Pick<CommandState, 'chats' | 'currentChatId' | 'draftFolder'>): string | null => {
  const chat = currentChat(s)
  return chat ? filesFolder(chat) : s.draftFolder
}

/** The thinking level the composer shows: the chat's, the one picked for a new chat, or Settings'. */
export const currentReasoning = (s: CurrentState): ReasoningLevel =>
  currentChat(s)?.reasoning ?? newChatStart(s).reasoning ?? s.settings?.newChatThinking ?? 'provider-default'

/** The persona the composer shows: the chat's, or the one a new chat starts with. Null for none. */
export const currentPersona = (s: CurrentState): Persona | null => {
  const chat = currentChat(s)
  return findPersona(s.personas, chat ? chat.personaId : newChatStart(s).personaId)
}

/** The open chat's messages; none for a new chat, or one that hasn't loaded. Always the same empty list. */
export const currentMessages = (s: Pick<CommandState, 'currentChatId' | 'messages'>): Message[] =>
  s.currentChatId ? (s.messages[s.currentChatId] ?? NO_MESSAGES) : NO_MESSAGES

/**
 * The selected message if it has other branches, else the last one on screen that does. Two
 * replies side by side are columns until you keep one, not versions to flip (BranchSwitcher).
 */
const branchAt = (messages: Message[], selectedId: string | null): Message | null => {
  const flips = (m: Message): boolean => !!m.branch && !m.comparedWith
  return messages.find((m) => m.id === selectedId && flips(m)) ?? messages.findLast(flips) ?? null
}

/**
 * The thinking level the composer's picker shows for the chat on screen: the one it's sent, so a
 * level the model doesn't list (Off, on Claude Code) shows as the one it becomes. Null when the
 * model can't think.
 */
function thinkingShown(model: ModelInfo | null, level: ReasoningLevel): string | null {
  return canThink(model) ? thinkingName(levelToSend(level, model ?? undefined)) : null
}

/**
 * The model Previous model (⌃⌘M) switches to: the one the chat, or the new chat, had before its
 * current one, while its provider is connected and still has it.
 */
function previousModel(s: CommandState): ModelInfo | null {
  const chat = currentChat(s)
  const ref = chat ? chat.previousModel : s.draftPreviousModel
  if (!ref || sameModel(ref, currentModel(s))) return null
  const connected = s.providers.some((p) => p.id === ref.providerId && p.connected)
  return (connected && availableModel(s.models, ref)) || null
}

/**
 * What the commands in shared/commands.ts see of the UI's state. Settings covers the chat, so
 * there it's as if none is open, and the chat's commands (⌘R, ⌥↑, Delete chat) don't act on one you can't
 * see. Nor do the provider and model, which the header picks for the chat.
 */
export function commandContext(s: CommandState): CommandContext {
  const onScreen = s.view === 'chat'
  const messages = onScreen ? currentMessages(s) : NO_MESSAGES
  // The reply to your latest message, even if it failed or is still coming. Never an older one:
  // none until that reply starts.
  const latest = messages.findLast((m) => m.role !== 'summary')
  const reply = latest?.role === 'assistant' ? latest : undefined
  const structured = reply ? structuredCopies(reply) : null
  const providerName = onScreen ? currentProviderName(s) : null
  return {
    view: s.view,
    chat: onScreen ? currentChat(s) : null,
    messages,
    messageSelected: onScreen && !!s.selectedMessageId,
    busy: !!s.currentChatId && isBusy(s.statuses[s.currentChatId]),
    waiting: onScreen && !!s.currentChatId && !!chatWait(s.currentChatId, s.merges ?? [], s.carryOns),
    lastReply: (reply && (structured?.json ?? messageText(reply))) || null,
    lastReplyCard: structured?.card ?? null,
    providerName,
    providerLogo: providerName ? (currentProvider(s)?.logo ?? null) : null,
    modelName: providerName ? modelName(s.models, currentModel(s)) : null,
    previousModel: onScreen ? previousModel(s) : null,
    starred: s.settings?.starredModels ?? NO_STARS,
    models: s.models,
    folder: onScreen ? currentFolder(s) : null,
    harness: onScreen ? currentHarness(s) : null,
    project: onScreen ? projectOf(currentFolder(s), s.projects) : null,
    projects: s.projects.length,
    folderChats: s.chats.some((c) => c.folder && !c.deletedAt),
    drafted: onScreen && drafted(s.drafts[s.currentChatId ?? '']),
    harnessModes: onScreen && s.modeChip ? (s.modeChip.plain ? PLAIN_MODE_IDS : HARNESS_MODE_IDS) : null,
    harnessMode: onScreen ? (s.modeChip?.mode ?? null) : null,
    latestChanges: latestChanges(messages),
    linkedFrom: onScreen && s.currentChatId ? (s.linkedFrom[s.currentChatId]?.length ?? 0) : 0,
    alongside: onScreen && !!s.alongside[s.currentChatId ?? ''],
    queued: onScreen && !!s.currentChatId && !!s.queued[s.currentChatId],
    recording: s.settings?.recordRequests ?? false,
    replacing:
      onScreen &&
      !!s.currentChatId &&
      s.selection?.chatId === s.currentChatId &&
      s.selection.replaces &&
      reply?.status === 'complete',
    thinkingName: providerName ? thinkingShown(currentModelInfo(s), currentReasoning(s)) : null,
    branched: branchAt(messages, s.selectedMessageId),
    // The selected message, else the last reply (11.12): what ⌘K's Bookmark message marks.
    bookmarkable:
      messages.find((m) => m.id === s.selectedMessageId) ?? messages.findLast((m) => m.role === 'assistant') ?? null,
    personaName: onScreen ? (currentPersona(s)?.name ?? null) : null,
    personas: s.personas.length,
    pinCount: onScreen && s.currentChatId ? (s.pins[s.currentChatId]?.length ?? 0) : 0,
    clipboardHistory: !!s.settings?.clipboardHistory,
    cameFromApp: onScreen && s.settings?.cameFromChip !== 'off' ? appOnly(s.cameFrom) : null,
    cameFromOffer: onScreen && s.settings?.cameFromChip !== 'off' && s.cameFrom ? offerFor(s.cameFrom) : null,
    temporary: onScreen && (s.currentChatId ? !!currentChat(s)?.temporary : !!s.draftTemporary),
    expanded: s.expanded,
    pinned: s.pinned,
    clickAway: clickAwayNow(s),
    // The small window's list is hidden until ⌘\ opens it as a modal.
    sidebarHidden: s.expanded ? s.sidebarHidden : !s.sidebarModal,
    chats: s.chats,
    ...sidebarSteps(s),
    ...historySteps(s),
    nextUnreadChatId: s.chats.find((c) => c.id !== s.currentChatId && s.statuses[c.id]?.type === 'unread')?.id ?? null,
    // Only chats still in the list, so the count matches the Running page's chats.
    runningChats: s.chats.filter(
      (c) => !c.handOff && (isBusy(s.statuses[c.id]) || chatWait(c.id, s.merges ?? [], s.carryOns)),
    ).length,
    deletedChat: s.deletedChat,
    savedPrompts: s.prompts.length,
    providers: s.providers,
    localOnly: s.settings?.localOnly ?? false,
    webSearch: onScreen ? webSearchOn(s) : null,
    appearance: s.settings?.appearance ?? 'system',
    themeName: themeName(s.settings?.theme ?? 'pockagent', s.settings?.customThemes ?? []),
    windowOpens: s.settings?.windowOpens ?? 'cursor',
    textSize: s.settings?.textSize ?? 100,
    messageFont: s.settings?.messageFont ?? 'system',
    density: s.settings?.density ?? 'comfortable',
    editor: s.settings?.editor ?? 'default',
  }
}
