import { create } from 'zustand'
import { toast } from 'sonner'
import type {
  AppEvent,
  AttachmentInput,
  Chat,
  ChatStatus,
  ClipboardOffer,
  ContextSize,
  Message,
  ModelRef,
  ProviderId,
  ProviderInfo,
  RetryNote,
  Settings,
} from '@shared/types'
import { pickModelForProvider } from '@shared/default-model'
import { applyPartUpdate } from '@shared/message-parts'
import { api } from './api'

export type View = 'chat' | 'settings'

/** A list ⌘K can switch to, e.g. "Model: …" opens the models. */
export type PalettePage = 'provider' | 'model'

/** A file waiting in the composer. `url` shows an image's thumbnail. */
export interface DraftAttachment {
  key: number
  input: AttachmentInput
  url?: string
}

export interface Draft {
  text: string
  attachments: DraftAttachment[]
}

const EMPTY_DRAFT: Draft = { text: '', attachments: [] }

interface State {
  ready: boolean
  settings: Settings | null
  providers: ProviderInfo[]
  defaultModel: ModelRef | null
  chats: Chat[]
  statuses: Record<string, ChatStatus>
  /** null means a new chat that hasn't been sent yet. */
  currentChatId: string | null
  /** The model picked for a new chat before its first message. */
  draftModel: ModelRef | null
  /** What you've typed and attached but not sent, per chat. '' is the new chat. */
  drafts: Record<string, Draft>
  /** Messages per chat, loaded when a chat is opened. */
  messages: Record<string, Message[]>
  /** Context warnings you closed, per chat. A worse one (near → over) shows again. */
  dismissedWarnings: Record<string, ContextSize['level']>
  /** Replies waiting to retry, by message id. Cleared when words arrive or the reply ends. */
  retries: Record<string, RetryNote>
  /** Chats whose older messages are being summarised right now. */
  compacting: Record<string, true>
  view: View
  paletteOpen: boolean
  palettePage: PalettePage | null
  expanded: boolean
  pinned: boolean
  clipboardOffer: ClipboardOffer | null
  /** Bumped to ask the composer to take focus. */
  focusRequest: number
}

interface Actions {
  init(): Promise<void>
  openChat(chatId: string | null): Promise<void>
  setView(view: View): void
  setPaletteOpen(open: boolean): void
  /** Opens ⌘K, at one of its lists if `page` is given. */
  openPalette(page?: PalettePage | null): void
  setPalettePage(page: PalettePage | null): void
  setModel(model: ModelRef): Promise<void>
  /** Switches provider, picking the model you last used with it (or its best one). */
  setProvider(providerId: ProviderId): Promise<void>
  send(text: string, attachments: AttachmentInput[]): Promise<void>
  updateDraft(chatId: string | null, change: (draft: Draft) => Draft): void
  /** Moves a chat out of the list, with Undo. Archiving the open chat starts a new one. */
  archive(chat: Chat): void
  focusComposer(): void
}

export const useStore = create<State & Actions>()((set, get) => {
  const loadChats = async (): Promise<void> => set({ chats: await api.chats.list() })
  const loadProviders = async (): Promise<void> => {
    const [providers, defaultModel] = await Promise.all([api.providers.list(), api.providers.defaultModel()])
    set({ providers, defaultModel })
  }
  const loadMessages = async (chatId: string): Promise<void> => {
    const messages = await api.messages.list(chatId)
    set((s) => ({ messages: { ...s.messages, [chatId]: messages } }))
  }

  /** Applies `change` to one chat's loaded messages; chats that aren't loaded are skipped. */
  const updateMessages = (chatId: string, change: (messages: Message[]) => Message[]): void =>
    set((s) => {
      const current = s.messages[chatId]
      return current ? { messages: { ...s.messages, [chatId]: change(current) } } : {}
    })

  const clearRetry = (messageId: string): void => {
    if (!get().retries[messageId]) return
    set((s) => {
      const retries = { ...s.retries }
      delete retries[messageId]
      return { retries }
    })
  }

  const handleEvent = (event: AppEvent): void => {
    switch (event.type) {
      case 'message-added':
        updateMessages(event.message.chatId, (list) =>
          list.some((m) => m.id === event.message.id) ? list : [...list, event.message],
        )
        break
      case 'message-delta':
        clearRetry(event.messageId)
        updateMessages(event.chatId, (list) =>
          list.map((m) => (m.id === event.messageId ? { ...m, parts: applyPartUpdate(m.parts, event.update) } : m)),
        )
        break
      case 'message-retrying':
        set((s) => ({ retries: { ...s.retries, [event.messageId]: event.retry } }))
        break
      case 'message-updated':
        clearRetry(event.message.id)
        updateMessages(event.message.chatId, (list) => list.map((m) => (m.id === event.message.id ? event.message : m)))
        break
      case 'messages-changed':
        if (get().messages[event.chatId]) void loadMessages(event.chatId)
        break
      case 'compacting':
        set((s) => {
          const compacting = { ...s.compacting }
          if (event.active) compacting[event.chatId] = true
          else delete compacting[event.chatId]
          return { compacting }
        })
        break
      case 'chats-changed':
        void loadChats()
        break
      case 'statuses':
        set({ statuses: event.statuses })
        break
      case 'settings-changed':
        set({ settings: event.settings })
        void loadProviders()
        break
      case 'providers-changed':
        void loadProviders()
        break
      case 'window-shown':
        set({ clipboardOffer: event.clipboard })
        get().focusComposer()
        break
      case 'open-chat':
        void get().openChat(event.chatId)
        break
      case 'navigate':
        if (event.view === 'settings') set({ view: 'settings', paletteOpen: false })
        else set({ paletteOpen: true })
        break
      case 'window-mode':
        set({ expanded: event.expanded, pinned: event.pinned })
        break
      case 'toast':
        if (event.kind === 'error') toast.error(event.message)
        else toast(event.message)
        break
    }
  }

  let initialised = false

  return {
    ready: false,
    settings: null,
    providers: [],
    defaultModel: null,
    chats: [],
    statuses: {},
    currentChatId: null,
    draftModel: null,
    messages: {},
    retries: {},
    compacting: {},
    dismissedWarnings: {},
    view: 'chat',
    paletteOpen: false,
    palettePage: null,
    expanded: false,
    pinned: false,
    clipboardOffer: null,
    focusRequest: 0,
    drafts: {},

    async init() {
      // React runs effects twice in development; listening twice would apply every event twice.
      if (initialised) return
      initialised = true
      api.onEvent(handleEvent)
      api.window.ready()
      const [settings] = await Promise.all([api.settings.get(), loadChats(), loadProviders()])
      set({ settings, ready: true })
    },

    async openChat(chatId) {
      set({ currentChatId: chatId, view: 'chat', paletteOpen: false, draftModel: null })
      api.chats.viewing(chatId)
      if (chatId) await loadMessages(chatId)
      get().focusComposer()
    },

    setView: (view) => set({ view }),
    setPaletteOpen: (paletteOpen) => set(paletteOpen ? { paletteOpen } : { paletteOpen, palettePage: null }),
    openPalette: (page = null) => set({ paletteOpen: true, palettePage: page }),
    setPalettePage: (palettePage) => set({ palettePage }),
    focusComposer: () => set((s) => ({ focusRequest: s.focusRequest + 1 })),

    async setModel(model) {
      const { currentChatId } = get()
      if (currentChatId) await api.chats.setModel(currentChatId, model)
      else set({ draftModel: model })
    },

    async setProvider(providerId) {
      const { providers, chats, settings } = get()
      const models = providers.find((p) => p.id === providerId && p.connected)?.models ?? []
      const recent = chats.map((c) => c.model) // newest first
      const model = pickModelForProvider(models, recent, settings?.defaultModel ?? null)
      if (model) await get().setModel(model)
    },

    async send(text, attachments) {
      let chatId = get().currentChatId
      if (!chatId) {
        // A new chat is only saved once you send something.
        const chat = await api.chats.create(get().draftModel ?? undefined)
        chatId = chat.id
        set((s) => ({ currentChatId: chat.id, draftModel: null, messages: { ...s.messages, [chat.id]: [] } }))
        api.chats.viewing(chat.id)
      }
      await api.messages.send(chatId, text, attachments)
    },

    updateDraft(chatId, change) {
      const key = chatId ?? ''
      set((s) => ({ drafts: { ...s.drafts, [key]: change(s.drafts[key] ?? EMPTY_DRAFT) } }))
    },

    archive(chat) {
      void api.chats.archive(chat.id)
      if (chat.id === get().currentChatId) void get().openChat(null)
      toast(`Archived “${chat.title}”`, {
        action: { label: 'Undo', onClick: () => void api.chats.unarchive(chat.id) },
      })
    },
  }
})

/** The chat on screen, or null for a new one. */
export const useCurrentChat = (): Chat | null => useStore((s) => s.chats.find((c) => c.id === s.currentChatId) ?? null)

/** The provider of the model the header shows. */
export const useCurrentProvider = (): ProviderInfo | null => {
  const model = useCurrentModel()
  return useStore((s) => s.providers.find((p) => p.id === model?.providerId) ?? null)
}

/** The model the header shows: the chat's, the one picked for a new chat, or the default. */
export const useCurrentModel = (): ModelRef | null =>
  useStore((s) => s.chats.find((c) => c.id === s.currentChatId)?.model ?? s.draftModel ?? s.defaultModel)

const EMPTY: Message[] = []
export const useCurrentMessages = (): Message[] =>
  useStore((s) => (s.currentChatId ? (s.messages[s.currentChatId] ?? EMPTY) : EMPTY))

/**
 * Whether Compact has anything to do: messages before your latest one, since the last summary.
 * The same rule as planCompaction in core/ai/context/compaction.ts.
 */
export const canCompact = (messages: Message[]): boolean =>
  messages.findLastIndex((m) => m.role === 'user') > messages.findLastIndex((m) => m.role === 'summary') + 1

export const useDraft = (chatId: string | null): Draft => useStore((s) => s.drafts[chatId ?? ''] ?? EMPTY_DRAFT)

export const hasAnyProvider = (providers: ProviderInfo[]): boolean => providers.some((p) => p.connected)

// Lets development tools poke at state (e.g. to preview the UI with sample chats).
if (import.meta.env.DEV) Object.assign(window, { __store: useStore })
