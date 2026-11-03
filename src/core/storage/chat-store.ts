import type {
  AttachmentInput,
  Chat,
  Message,
  MessageRole,
  MessageStatus,
  ModelRef,
  SearchResult,
  TitleSource,
} from '@shared/types'

export interface NewMessage {
  chatId: string
  role: MessageRole
  content: string
  model?: ModelRef | null
  status?: MessageStatus
  attachments?: AttachmentInput[]
}

export interface MessagePatch {
  content?: string
  status?: MessageStatus
  error?: string | null
}

export interface ChatPatch {
  title?: string
  titleSource?: TitleSource
  model?: ModelRef
}

/**
 * Where chats live. v1 is SQLite on this machine (`SqliteChatStore`); an account-backed
 * store can implement the same interface later. Methods are async so a network store fits.
 * Deletes are soft (they set `deletedAt`) so a sync service can pass them on.
 */
export interface ChatStore {
  listChats(): Promise<Chat[]>
  getChat(id: string): Promise<Chat | null>
  createChat(model: ModelRef): Promise<Chat>
  updateChat(id: string, patch: ChatPatch): Promise<Chat>
  deleteChat(id: string): Promise<void>

  listMessages(chatId: string): Promise<Message[]>
  addMessage(input: NewMessage): Promise<Message>
  updateMessage(id: string, patch: MessagePatch): Promise<Message>
  /** Removes `messageId` and every message after it in its chat. */
  deleteMessagesFrom(chatId: string, messageId: string): Promise<void>
  getAttachmentData(id: string): Promise<{ mediaType: string; data: Uint8Array } | null>

  search(query: string): Promise<SearchResult[]>
  /** Marks messages left 'streaming' by a crash or quit as stopped. */
  recoverInterrupted(): Promise<void>
  close(): void
}
