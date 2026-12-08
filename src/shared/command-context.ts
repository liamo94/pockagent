import { isBusy } from './chat-status'
import type { CommandContext } from './commands'
import { messageText } from './message-parts'
import { modelName, sameModel } from './model-ref'
import { canThink, thinkingName } from './reasoning'
import type {
  Chat,
  ChatStatus,
  Message,
  ModelInfo,
  ModelRef,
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
  /** The thinking level picked for a new chat before its first message. Null is Settings' level. */
  draftReasoning: ReasoningLevel | null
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

/** The model the header shows: the chat's, the one picked for a new chat, or the default. */
export const currentModel = (
  s: Pick<CommandState, 'chats' | 'currentChatId' | 'draftModel' | 'defaultModel'>,
): ModelRef | null => currentChat(s)?.model ?? s.draftModel ?? s.defaultModel

/** The provider of the model the header shows. */
export const currentProvider = (
  s: Pick<CommandState, 'chats' | 'currentChatId' | 'draftModel' | 'defaultModel' | 'providers'>,
): ProviderInfo | null => s.providers.find((p) => p.id === currentModel(s)?.providerId) ?? null

/** What's known about the model the header shows: its price, limits and whether it thinks. */
export const currentModelInfo = (
  s: Pick<CommandState, 'chats' | 'currentChatId' | 'draftModel' | 'defaultModel' | 'providers'>,
): ModelInfo | null => currentProvider(s)?.models.find((m) => sameModel(m, currentModel(s))) ?? null

/** The thinking level the composer shows: the chat's, the one picked for a new chat, or Settings'. */
export const currentReasoning = (
  s: Pick<CommandState, 'chats' | 'currentChatId' | 'draftReasoning' | 'settings'>,
): ReasoningLevel => currentChat(s)?.reasoning ?? s.draftReasoning ?? s.settings?.newChatThinking ?? 'provider-default'

/** The open chat's messages; none for a new chat, or one that hasn't loaded. Always the same empty list. */
export const currentMessages = (s: Pick<CommandState, 'currentChatId' | 'messages'>): Message[] =>
  s.currentChatId ? (s.messages[s.currentChatId] ?? NO_MESSAGES) : NO_MESSAGES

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
    thinkingName: provider && canThink(currentModelInfo(s)) ? thinkingName(currentReasoning(s)) : null,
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
