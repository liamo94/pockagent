import { isBusy } from './chat-status'
import type { CommandContext } from './commands'
import { messageText } from './message-parts'
import { modelName } from './model-ref'
import type { Chat, ChatStatus, Message, ModelRef, ProviderInfo, Settings } from './types'

/** The parts of the UI's state that commands read. The UI's store (renderer/src/lib/store.ts) has them all. */
export interface CommandState {
  view: 'chat' | 'settings'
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
  defaultModel: ModelRef | null
  providers: ProviderInfo[]
  settings: Settings | null
  expanded: boolean
  pinned: boolean
  sidebarHidden: boolean
  deletedChat: Chat | null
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

/** The open chat's messages; none for a new chat, or one that hasn't loaded. Always the same empty list. */
export const currentMessages = (s: Pick<CommandState, 'currentChatId' | 'messages'>): Message[] =>
  s.currentChatId ? (s.messages[s.currentChatId] ?? NO_MESSAGES) : NO_MESSAGES

/**
 * What the commands in shared/commands.ts see of the UI's state. Settings covers the chat, so
 * there it's as if none is open, and the chat's commands (⌘⌫, ⌘R, ⌥↑) don't act on one you can't see.
 */
export function commandContext(s: CommandState): CommandContext {
  const onScreen = s.view === 'chat'
  const messages = onScreen ? currentMessages(s) : NO_MESSAGES
  // The latest reply, even if it failed or is still coming; not an older one in its place.
  const reply = messages.findLast((m) => m.role === 'assistant')
  const provider = currentProvider(s)
  return {
    chat: onScreen ? currentChat(s) : null,
    messages,
    messageSelected: onScreen && !!s.selectedMessageId,
    busy: !!s.currentChatId && isBusy(s.statuses[s.currentChatId]),
    lastReply: (reply && messageText(reply)) || null,
    providerName: provider?.name ?? null,
    modelName: provider ? modelName(provider.models, currentModel(s)) : null,
    expanded: s.expanded,
    pinned: s.pinned,
    sidebarHidden: s.sidebarHidden,
    chats: s.chats,
    nextUnreadChatId: s.chats.find((c) => c.id !== s.currentChatId && s.statuses[c.id]?.type === 'unread')?.id ?? null,
    // Only chats still in the list, so the count matches the "Running chats…" page.
    runningChats: s.chats.filter((c) => isBusy(s.statuses[c.id])).length,
    deletedChat: s.deletedChat,
    providers: s.providers,
    appearance: s.settings?.appearance ?? 'system',
    editor: s.settings?.editor ?? 'default',
  }
}
