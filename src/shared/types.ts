// Types shared by the main process and the UI.

/** Providers you connect with an API key. */
export type KeyProviderId = 'anthropic' | 'openai'
/** Claude Code uses the Claude subscription you're signed in to on this Mac. */
export type ProviderId = KeyProviderId | 'claude-code'

export interface ModelRef {
  providerId: ProviderId
  modelId: string
}

/** US dollars per million tokens. */
export interface ModelPrice {
  input: number
  output: number
}

export interface ModelInfo extends ModelRef {
  name: string
  /** Rough price, when the catalogue knows the model. */
  price?: ModelPrice
  /** One line on what the model is good for. */
  about?: string
  /** 'plan': covered by your subscription (Claude Code) rather than billed per token. */
  billing?: 'plan'
}

interface ProviderBase {
  name: string
  /** Ready to chat with: a key is saved, or Claude Code is connected. */
  connected: boolean
  /** One line for Settings, e.g. "Key ending 4f2a" or "Signed in · Pro plan". */
  status: string | null
  models: ModelInfo[]
}

export type ProviderInfo =
  | (ProviderBase & {
      kind: 'api-key'
      id: KeyProviderId
      /** Where to get a key, shown in the add-key form. */
      keyUrl: string
      keyPlaceholder: string
    })
  | (ProviderBase & { kind: 'claude-code'; id: 'claude-code' })

export type KeyProviderInfo = Extract<ProviderInfo, { kind: 'api-key' }>

/** Every record carries these so a future sync service can merge without a migration. */
export interface Timestamps {
  createdAt: number
  updatedAt: number
  deletedAt: number | null
}

/** 'pending' means no title yet; 'auto' was written by a model; 'user' was typed by you. */
export type TitleSource = 'pending' | 'auto' | 'user'

export interface Chat extends Timestamps {
  id: string
  title: string
  titleSource: TitleSource
  model: ModelRef
}

export type MessageRole = 'user' | 'assistant'
export type MessageStatus = 'complete' | 'streaming' | 'stopped' | 'error'

export type AttachmentKind = 'image' | 'text'

export interface AttachmentMeta {
  id: string
  kind: AttachmentKind
  name: string
  mediaType: string
  size: number
}

export interface Message extends Timestamps {
  id: string
  chatId: string
  role: MessageRole
  content: string
  /** The model that wrote an assistant message. */
  model: ModelRef | null
  status: MessageStatus
  error: string | null
  attachments: AttachmentMeta[]
}

/** An attachment on its way in from the UI, before it's saved. */
export interface AttachmentInput {
  kind: AttachmentKind
  name: string
  mediaType: string
  data: Uint8Array
}

export interface SearchResult {
  chatId: string
  title: string
  /** A bit of matching message text with the match wrapped in [[ ]], or null for a title match. */
  snippet: string | null
  updatedAt: number
}

export type ChatStatus = 'streaming' | 'unread' | 'error'

export type Appearance = 'system' | 'light' | 'dark'

export interface Settings {
  defaultModel: ModelRef | null
  systemPrompt: string
  appearance: Appearance
  theme: string
  /** Electron accelerators, e.g. "Control+Alt+Space". */
  shortcuts: { toggle: string; newChat: string }
  notifications: boolean
  launchAtLogin: boolean
}

export interface ClipboardOffer {
  kind: 'text' | 'image'
  /** A short preview for text, a size like "1280×720" for images. */
  preview: string
}

/** Events the main process pushes to the UI. */
export type AppEvent =
  | { type: 'message-added'; message: Message }
  | { type: 'message-delta'; chatId: string; messageId: string; text: string }
  | { type: 'message-updated'; message: Message }
  | { type: 'chats-changed' }
  /** Messages were removed or rewritten (edit, regenerate); reload the chat. */
  | { type: 'messages-changed'; chatId: string }
  | { type: 'statuses'; statuses: Record<string, ChatStatus> }
  | { type: 'settings-changed'; settings: Settings }
  | { type: 'providers-changed' }
  | { type: 'window-shown'; clipboard: ClipboardOffer | null }
  | { type: 'open-chat'; chatId: string | null }
  | { type: 'navigate'; view: 'settings' | 'palette' }
  | { type: 'window-mode'; expanded: boolean; pinned: boolean }
  | { type: 'toast'; message: string; kind: 'info' | 'error' }
