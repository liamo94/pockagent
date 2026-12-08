import { isBusy } from './chat-status'
import type { CommandContext } from './commands'
import { messageText } from './message-parts'
import { availableModel, modelName, sameModel } from './model-ref'
import { findPersona, personaSettings } from './personas'
import { canThink, levelToSend, thinkingName } from './reasoning'
import type {
  Chat,
  ChatStatus,
  Message,
  ModelInfo,
  ModelRef,
  NewChat,
  Persona,
  Pin,
  ProviderInfo,
  ReasoningLevel,
  SavedPrompt,
  Settings,
} from './types'

/** The parts of the UI's state that commands read. The UI's store (renderer/src/lib/store.ts) has them all. */
export interface CommandState {
  view: 'chat' | 'settings' | 'inspector' | 'usage'
  /** Every chat, archived ones too, most recently active first. */
  chats: Chat[]
  /** null for a new chat that hasn't been sent yet. */
  currentChatId: string | null
  /** Messages per chat, for the chats that are loaded. */
  messages: Record<string, Message[]>
  statuses: Record<string, ChatStatus>
  selectedMessageId: string | null
  /** The model picked for a new chat before its first message. */
  draftModel: ModelRef | null
  /** A new chat's own system prompt, set before its first message. Null uses your custom instructions. */
  draftSystemPrompt: string | null
  /** The thinking level picked for a new chat before its first message. Null is Settings' level. */
  draftReasoning: ReasoningLevel | null
  /**
   * The persona picked for a new chat before its first message, or null for none. Undefined until
   * you pick, and Settings' persona for new chats fills in what you haven't set (newChatStart).
   */
  draftPersonaId: string | null | undefined
  personas: Persona[]
  /** What's pinned to each chat that's been opened. */
  pins: Record<string, Pin[]>
  defaultModel: ModelRef | null
  providers: ProviderInfo[]
  settings: Settings | null
  expanded: boolean
  pinned: boolean
  sidebarHidden: boolean
  deletedChat: Chat | null
  prompts: SavedPrompt[]
  /** What's typed in each chat's composer, by chat ID ('' for a new chat). */
  drafts: Record<string, { text: string }>
}

const NO_MESSAGES: Message[] = []

/** The open chat, or null for a new one. */
export const currentChat = (s: Pick<CommandState, 'chats' | 'currentChatId'>): Chat | null =>
  s.chats.find((c) => c.id === s.currentChatId) ?? null

/** What a new chat's settings are worked out from. */
type DraftState = Pick<
  CommandState,
  'draftModel' | 'draftSystemPrompt' | 'draftReasoning' | 'draftPersonaId' | 'personas' | 'providers' | 'settings'
>

/**
 * What a new chat starts with: what you've picked for it, then what Settings' persona for new chats
 * sets, until you pick a persona (or none) yourself. A model or level left null here is filled in
 * later: the default model, and Settings' level.
 */
export function newChatStart(s: DraftState): NewChat {
  const fallback = s.draftPersonaId === undefined ? findPersona(s.personas, s.settings?.newChatPersona) : null
  const from = fallback ? personaSettings(fallback, s.providers).settings : {}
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
 * the answer box for this one question) over both. Off goes to the model's default on a model
 * that can't turn thinking off (Claude Code).
 */
export function quickStart(s: DraftState & Pick<CommandState, 'defaultModel'>, chosen: ModelRef | null): NewChat {
  const start = newChatStart(s)
  const setting = s.settings?.quickModel
  const model = chosen ?? (availableModel(s.providers, setting) ? setting! : start.model)
  const info = availableModel(s.providers, model ?? s.defaultModel)
  const level = s.settings?.quickThinking ?? start.reasoning ?? null
  const takesOff = !info?.capabilities?.reasoningLevels || info.capabilities.reasoningLevels.includes('none')
  return { ...start, model, reasoning: level === 'none' && !takesOff ? 'provider-default' : level }
}

type CurrentState = Pick<CommandState, 'chats' | 'currentChatId' | 'defaultModel'> & DraftState

/** The model the header shows: the chat's, the one picked for a new chat, or the default. */
export const currentModel = (s: CurrentState): ModelRef | null =>
  currentChat(s)?.model ?? newChatStart(s).model ?? s.defaultModel

/** The provider of the model the header shows. */
export const currentProvider = (s: CurrentState): ProviderInfo | null =>
  s.providers.find((p) => p.id === currentModel(s)?.providerId) ?? null

/** What's known about the model the header shows: its price, limits and whether it thinks. */
export const currentModelInfo = (s: CurrentState): ModelInfo | null =>
  currentProvider(s)?.models.find((m) => sameModel(m, currentModel(s))) ?? null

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
 * What the commands in shared/commands.ts see of the UI's state. Settings covers the chat, so
 * there it's as if none is open, and the chat's commands (⌘⌫, ⌘R, ⌥↑) don't act on one you can't
 * see. Nor do the provider and model, which the header picks for the chat.
 */
export function commandContext(s: CommandState): CommandContext {
  const onScreen = s.view === 'chat'
  const messages = onScreen ? currentMessages(s) : NO_MESSAGES
  // The reply to your latest message, even if it failed or is still coming. Never an older one:
  // none until that reply starts.
  const latest = messages.findLast((m) => m.role !== 'summary')
  const reply = latest?.role === 'assistant' ? latest : undefined
  const provider = onScreen ? currentProvider(s) : null
  return {
    chat: onScreen ? currentChat(s) : null,
    messages,
    messageSelected: onScreen && !!s.selectedMessageId,
    busy: !!s.currentChatId && isBusy(s.statuses[s.currentChatId]),
    hasDraft: onScreen && !!s.drafts[s.currentChatId ?? '']?.text.trim(),
    lastReply: (reply && messageText(reply)) || null,
    providerName: provider?.name ?? null,
    modelName: provider ? modelName(provider.models, currentModel(s)) : null,
    thinkingName: provider ? thinkingShown(currentModelInfo(s), currentReasoning(s)) : null,
    branched: branchAt(messages, s.selectedMessageId),
    personaName: onScreen ? (currentPersona(s)?.name ?? null) : null,
    personas: s.personas.length,
    pinCount: onScreen && s.currentChatId ? (s.pins[s.currentChatId]?.length ?? 0) : 0,
    expanded: s.expanded,
    pinned: s.pinned,
    sidebarHidden: s.sidebarHidden,
    chats: s.chats,
    nextUnreadChatId: s.chats.find((c) => c.id !== s.currentChatId && s.statuses[c.id]?.type === 'unread')?.id ?? null,
    // Only chats still in the list, so the count matches the "Running chats…" page.
    runningChats: s.chats.filter((c) => isBusy(s.statuses[c.id])).length,
    deletedChat: s.deletedChat,
    savedPrompts: s.prompts.length,
    providers: s.providers,
    appearance: s.settings?.appearance ?? 'system',
    editor: s.settings?.editor ?? 'default',
  }
}
