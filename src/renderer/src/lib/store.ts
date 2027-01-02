import { isWorker } from '@shared/hand-offs'
import type { MergeRequest } from '@shared/merges'
import type { CarryOn } from '@shared/waiting'
import type { ToolChoices, ToolGroup } from '@shared/model-tools'
import { create } from 'zustand'
import { toast } from 'sonner'
import { setupSummary, toMake } from '@shared/worktrees'
import type { CameFrom } from '@shared/came-from'
import type { UpdateStatus } from '@shared/updates'
import { keepUnchanged } from '@shared/keep-unchanged'
import type { HarnessMode } from '@shared/types'
import type { McpServerInfo } from '@shared/mcp'
import type {
  BackupChoice,
  ImportSummary,
  AppRef,
  AppEvent,
  Aside,
  AttachmentFile,
  AttachmentInput,
  Chat,
  ChatStatus,
  ClipboardOffer,
  ContextSize,
  DocumentPicture,
  Memory,
  Message,
  ModelInfo,
  ModelRef,
  Persona,
  Pin,
  Project,
  ProviderId,
  ProviderInfo,
  ReasoningLevel,
  ReplyFormat,
  RecordedRequest,
  RequestSummary,
  SavedPrompt,
  Settings,
} from '@shared/types'
import { pickKey, type Picks } from '@shared/frecency'
import type { DeepLink } from '@shared/deep-link'
import { speak, stopSpeaking } from './speech'
import type { FileStamp, FolderListing } from '@shared/folders'
import { isBusy } from '@shared/chat-status'
import {
  currentChat,
  currentMessages,
  currentModel,
  currentModelInfo,
  currentPersona,
  currentProvider,
  currentProviderName,
  currentReasoning,
  newChatStart,
  quickModelFor,
  quickStart,
} from '@shared/command-context'
import { chatSettings, findPersona, personaSettings, settingsBefore } from '@shared/personas'
import type { ChatFilter } from '@shared/chat-filter'
import { projectSettings } from '@shared/projects'
import { listOf } from '@shared/format'
import { rememberedFact } from '@shared/memory'
import { pinName } from '@shared/pins'
import { pickModelForProvider } from '@shared/default-model'
import { stepSelection } from '@shared/message-actions'
import { joinDrafts, sendsQueued, waitsForWake } from '@shared/message-queue'
import { replyFormat } from '@shared/structured'
import { applyDelta, messageText } from '@shared/message-parts'
import { Batcher } from '@shared/batcher'
import { pickDescriber } from '@shared/model-picks'
import { availableModel, sameModel } from '@shared/model-ref'
import { fillInComposer, placeholdersIn, today } from '@shared/placeholders'
import { SELECTION_ACTIONS, type SelectionChoice } from '@shared/selection-actions'
import { setFold, type OpenFolds } from '@shared/open-folds'
import { archivedMessage, AUTO_ARCHIVE_LOOK, autoArchiveEvery, chatsToArchive } from '@shared/auto-archive'
import { NO_SELECTION, type ChatSelection } from '@shared/chat-selection'
import { archiveChatsAfter } from '@shared/settings'
import { snoozeLabel } from '@shared/snooze'
import { chatCreated, NO_HISTORY, stepHistory, visit, type ChatHistory } from '@shared/chat-history'
import {
  chatsToKeep,
  finishChatCycle,
  bookmarkedChats,
  stepChatCycle,
  touchRecent,
  type ChatCycle,
} from '@shared/recent-chats'
import { openingRequest } from '@shared/requests'
import { pageToShow, type SettingsPageId } from '@shared/settings-pages'
import { sameTag } from '@shared/tags'
import { HIDE_MS, OPEN_MS } from '@shared/window-motion'
import { api, reportErrors } from './api'
import { formatShortcut } from './format'
import { shrinkImage } from './attachments'
import { keepMasks, maskForNewChat, moveMasks } from './secrets'
import { markPastedSkills } from './pasted-skills'

export type View = 'chat' | 'settings' | 'inspector' | 'usage' | 'tool-log'

/** A list ⌘K can switch to, e.g. "Model: …" opens the models. */
export type PalettePage =
  | 'clipboard-history'
  | 'chat-tools'
  | 'model-tools'
  | 'provider'
  | 'model'
  | 'thinking'
  | 'rerun'
  | 'shape'
  | 'alongside'
  | 'persona'
  | 'pins'
  | 'chat'
  | 'running'
  | 'rename'
  | 'tags'
  | 'snooze'
  | 'export'
  | 'saved'
  | 'bookmarks'
  | 'costs'
  | 'appearance'
  | 'theme'
  | 'window-size'
  | 'window-place'
  | 'window-opens'
  | 'message-font'
  | 'density'
  | 'shortcuts'
  | 'info'
  | 'prompt'
  | 'link'
  | 'message'
  | 'folder'
  | 'link-chat'
  | 'linked-from'
  | 'projects'
  | 'folder-chats'
  | 'filtered-chats'
  | 'continue'
  | 'open-in'
  | 'github'
  | 'branches'
  | 'all-branches'
  | 'worktrees'
  | 'files'
  | 'remember'
  | 'pin-note'
  | 'task'
  | 'ask'
  | 'setting'

type MessageDelta = Extract<AppEvent, { type: 'message-delta' }>

/** The attachments whose text the model reads can be shown (AttachmentTextDialog). */
export type AttachmentTextKind = 'audio' | 'page' | 'pdf' | 'document' | 'folder' | 'image' | 'chat' | 'skill' | 'app'

/** What the model reads of an attachment, open to read, with a Word or PowerPoint file's pictures (8.10). */
export interface AttachmentText {
  name: string
  text: string
  kind: AttachmentTextKind
  /** `off` when you chose to send it without them. */
  pictures?: { list: DocumentPicture[]; file: AttachmentFile; off?: boolean }
}

/** A file waiting in the composer. `url` shows an image's thumbnail. */
export interface DraftAttachment {
  key: number
  input: AttachmentInput
  url?: string
  /** A folder: what main listed, and the paths you ticked in it (lib/folders.ts). */
  folder?: { listing: FolderListing; ticked: string[] }
  /** A file ticked in a folder: the folder's key. Its chip shows it, and removing it removes this. */
  inFolder?: number
  /**
   * Where a ticked or `@path` file was read from, and when it had last changed, so sending can
   * read it again if it has since (8.12, lib/folders.ts). A ticked file goes by its folder's handle
   * and its path there.
   */
  source?: { folderId?: string; path: string } & FileStamp
  /** Still being made, like audio being transcribed or a page being fetched: what the chip says meanwhile. It can't be sent yet. */
  waiting?: string
  /** A PDF's text once its scanned pages are read (8.9, lib/scans.ts), for What the model reads. */
  pdfText?: string
  /**
   * A file or folder an `@` mention attached, or a skill a `$` named (`$review`): the name it's
   * written as in the text, where it shows as a link in place of a chip (composer-mentions.tsx).
   * It goes only while that name is in the text (lib/folders.ts, sentAttachments).
   */
  mentioned?: string
}

export interface Draft {
  text: string
  attachments: DraftAttachment[]
  /** The shape the reply has to fit, from a saved prompt (structured output): its chip's × clears it. */
  format?: ReplyFormat | null
  /** Its words came from speaking (10.4), so its reply is read aloud. */
  spoken?: boolean
}

const EMPTY_DRAFT: Draft = { text: '', attachments: [] }

let nextAttachmentKey = 0
/** Brings the content back should a new size never come (12.3). */
let resizingTimer: ReturnType<typeof setTimeout> | undefined
/** ⌘⇧E's morph keeps the content hidden through window-mode, until window-resized. */
let holdResizing = false
/** When warmUp last asked main to open a connection. */
let lastWarmUp = 0
/** The providers have loaded once, so a first run's welcome is decided (12.16). */
let providersLoaded = false
/** Ends the content's grow or shrink as the window opens or hides (12.12). */
let motionTimer: ReturnType<typeof setTimeout> | undefined
/** Two frames on: the content is drawn as it starts before it moves. A hidden window draws none, so this waits for it to show. */
const afterNextFrame = (run: () => void): void => void requestAnimationFrame(() => requestAnimationFrame(run))
const reducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches
/** A file for the composer, with a thumbnail URL if it's an image. Revoke the URL once it's gone. */
export function draftAttachment(input: AttachmentInput): DraftAttachment {
  const url =
    input.kind === 'image'
      ? URL.createObjectURL(new Blob([input.data as BlobPart], { type: input.mediaType }))
      : undefined
  return { key: nextAttachmentKey++, input, url }
}

/** Adds an attachment to a chat's draft (null: the new chat's), after the ones already there. */
export const addToDraft = (chatId: string | null, item: DraftAttachment): void =>
  useStore.getState().updateDraft(chatId, (draft) => ({ ...draft, attachments: [...draft.attachments, item] }))

/** Copies of composer files with new keys and thumbnails, keeping which folder each was ticked in. */
export function copyDraftAttachments(items: DraftAttachment[]): DraftAttachment[] {
  const keys = new Map<number, number>()
  return items
    .map((item) => {
      const copy = { ...item, ...draftAttachment(item.input) }
      keys.set(item.key, copy.key)
      return copy
    })
    .map((copy) => (copy.inFolder === undefined ? copy : { ...copy, inFolder: keys.get(copy.inFolder) }))
}

/** Frees the thumbnails of attachments that are sent or removed. */
export const revokeUrls = (attachments: DraftAttachment[]): void =>
  attachments.forEach((a) => a.url && URL.revokeObjectURL(a.url))

/** A message waiting for the chat's reply to finish (shared/message-queue.ts), and when it was queued. */
export interface QueuedMessage extends Draft {
  at: number
}

/** The welcome's steps, in order (12.16). */
export const WELCOME_STEPS = ['connect', 'hotkey', 'paste'] as const
export type WelcomeStep = (typeof WELCOME_STEPS)[number]

interface State {
  ready: boolean
  settings: Settings | null
  /** The Mac's accent colour, for Settings → Appearance → Accent colour: Mac. */
  macAccent: string | null
  providers: ProviderInfo[]
  /** Every model the connected providers have, unticked ones too (7.24). Look models up here. */
  models: ModelInfo[]
  defaultModel: ModelRef | null
  chats: Chat[]
  /** What each chat is doing, from main. No entry means idle with nothing new. */
  statuses: Record<string, ChatStatus>
  /** null means a new chat that hasn't been sent yet. */
  currentChatId: string | null
  /** The model picked for a new chat before its first message. Kept until that message saves the chat. */
  draftModel: ModelRef | null
  /** The new chat's model before draftModel, for Previous model. The chat keeps it once saved. */
  draftPreviousModel: ModelRef | null
  /** The folder a new chat is linked to (8.1), kept like draftModel. New chats start with none. */
  draftFolder: string | null
  /** The new chat's Web toggle (9.4), until it's created: null for the default in Settings. */
  draftWebSearch: boolean | null
  /** Tool groups on or off for the new chat (12.22), before it's saved. */
  draftTools: ToolChoices
  /** The MCP servers the new chat won't use (9.6), until it's created. */
  draftMcpOff: string[]
  /** Whether Claude Code works in the new chat's folder (9.12), until it's created. */
  draftWorksInFolder: boolean
  /** The new chat's mode at work, until it's created; null for the default. */
  draftHarnessMode: HarnessMode | null
  /** Every MCP server, yours and Claude Code's (9.24), for the composer's plug menu. */
  mcpServers: McpServerInfo[]
  /** Where the tool log opens (9.3): a chat's runs, and a call to show, until it's shown. */
  toolLogFocus: { chatId: string; toolCallId?: string } | null
  /** Your home folder, which paths show as `~`. */
  home: string
  /** A new chat's own system prompt, set before its first message, and kept like draftModel. Null uses your custom instructions. */
  draftSystemPrompt: string | null
  /** A new chat's thinking level, set before its first message, and kept like draftModel. Null is Settings' level. */
  draftReasoning: ReasoningLevel | null
  /**
   * A new chat's persona, picked before its first message, or null for none. Undefined until you
   * pick, while Settings' persona for new chats fills in the rest (newChatStart).
   */
  draftPersonaId: string | null | undefined
  /** The new chat is a temporary one (7.2): in memory only, gone once you leave it. */
  draftTemporary: boolean
  /** The "System prompt…" dialog is open, for the chat on screen. */
  systemPromptOpen: boolean
  /** The "Link code…" dialog is open (8.3), for the chat on screen's draft. */
  linkCodeOpen: boolean
  /** The chats that link each opened chat in (8.4), most recently first. */
  linkedFrom: Record<string, { id: string; title: string }[]>
  /**
   * The recovery code (7.17) is showing, from Settings → Privacy or ⌘K: the code ('show'), or
   * asking whether to make a new one ('new', 7.20).
   */
  recoveryCodeOpen: false | 'show' | 'new'
  /** The folder picker is open, on a folder in a chat's draft: the chat ('' for a new one) and the folder's key. */
  folderPicker: { draft: string; key: number } | null
  /** What the model reads of an attachment, open to read: a transcript, a page's text, a folder's tree. */
  attachmentText: AttachmentText | null
  /** Auto-update's status (13.4), for Settings → About; null until asked for. */
  updateStatus: UpdateStatus | null
  /** Merge when green's requests (15.6): the card, the chip's mark and the transcript's line. */
  merges: MergeRequest[]
  /** Carry on when done's waits: a chat's Waiting, with the merges. */
  carryOns: CarryOn[]
  /** The update whose notes the What's new dialog shows (13.4): to `version`, up `from` the last, or null while it's closed. */
  whatsNew: { version: string; from: string } | null
  /** Audio in a chat's draft whose speakers are being named (8.14): the draft (null for a new chat) and its key. */
  namingSpeakers: { to: string | null; key: number } | null
  /** An export picked to import (11.4), whose dialog says what it adds before you import it. */
  importing: ImportSummary | null
  /** Backups to restore one of (11.7), which the Restore dialog lists. */
  restoring: BackupChoice[] | null
  /** Chats picked in the sidebar with ⌘-click, ⇧-click or ⌘A (11.8), to act on together. */
  chatSelection: ChatSelection
  /** The chats ⌘K's Snooze acts on, if a row or a selection opened it; else the chat on screen. */
  snoozing: string[] | null
  /** What you've typed and attached but not sent, per chat. '' is the new chat. */
  drafts: Record<string, Draft>
  /** Messages sent while a reply streams, per chat, to go when it's free. */
  queued: Record<string, QueuedMessage>
  /** What you sent between steps that the model hasn't read yet, by chat (9.5): the chip says it. */
  steering: Record<string, string>
  /**
   * Gemini's Search Suggestions, by reply: Google's own HTML, shown under the reply. Kept only here,
   * never saved, as Google's terms ask, so they're gone once the window reloads.
   */
  searchSuggestions: Record<string, string>
  /** Chats you opened this session, latest first, for ⌃Tab. */
  recentChatIds: string[]
  /** A ⌃Tab in progress (shared/recent-chats.ts). */
  chatCycle: ChatCycle | null
  /** The chats you've opened this session, for Back and Forward (11.9). */
  chatHistory: ChatHistory
  /** When chats were last archived by themselves (11.13), or 0 since launch. */
  autoArchivedAt: number
  /** Messages per chat, loaded when a chat is opened. */
  messages: Record<string, Message[]>
  /** How full the open chat is, from main. Check `chatId`: it can still be the last chat's. */
  contextSize: { chatId: string; size: ContextSize | null } | null
  /** Context warnings you closed, per chat. A worse one (near → over) shows again. */
  dismissedWarnings: Record<string, ContextSize['level']>
  /** How far reading each composer PDF's scanned pages has got (8.9), by its chip's key. */
  scanProgress: Record<number, { read: number; total: number }>
  view: View
  /** ⌘K, open at its commands (page null) or one of its lists. Null when it's closed. */
  /** ⌘K, open on its top level or one of its lists, with what to start the search with (8.15e). */
  /** ⌘K, open on a page or its top level; `messageId` is the message a page is about (Export…, 11.10). */
  palette: { page: PalettePage | null; query?: string; messageId?: string } | null
  expanded: boolean
  /** The window is changing size (⌘⇧E): its content is faded out until the new layout is in (12.3). */
  resizing: boolean
  /**
   * The welcome's step (12.16): connect a model, try the hotkey, allow paste back. Set on a first
   * run with nothing connected, and by Show welcome in ⌘K; null once it's done or skipped.
   */
  welcome: WelcomeStep | null
  /** How often ⌃⌥Space (or what you set) was pressed since launch: the welcome's hotkey step ticks. */
  hotkeyPresses: number
  /**
   * The content growing as the window fades in, or shrinking as it fades out (12.12): `from` is
   * drawn small, then `in` grows it from `origin` (null: the centre). Null when still.
   */
  windowMotion: { phase: 'from' | 'in' | 'out'; origin: { x: number; y: number } | null } | null
  pinned: boolean
  /** You hid the expanded window's sidebar with ⌘\. Kept until the app quits. */
  sidebarHidden: boolean
  /** The small window's chat list, open as a modal (⌘\): it has no room for the sidebar. */
  sidebarModal: boolean
  /** ⌥⌘F asked for the sidebar's search box; the sidebar focuses it once it's there, and says so. */
  chatSearchWanted: boolean
  clipboardOffer: ClipboardOffer | null
  /** What the app you opened pockagent from offers the composer (10.1). */
  cameFrom: CameFrom | null
  /** The app you opened pockagent from, until it opens again: its persona starts new chats (10.2). */
  cameFromApp: AppRef | null
  /** The reply being read aloud (10.4), for its button to say Stop. */
  speakingId: string | null
  setSpeakingId(id: string | null): void
  /** A message you spoke was sent: its reply, in that chat (any, for a new one), is read aloud once done. */
  awaitingSpoken: { chatId: string | null; at: number } | null
  expectSpokenReply(chatId: string | null): void
  setCameFrom(cameFrom: CameFrom | null): void
  /** What you've picked in ⌘K and how much lately (shared/frecency.ts). */
  picks: Picks
  /** The saved prompt Settings opens with its editor showing, from ⌘K's actions. */
  promptToEdit: string | null
  /** Counts Jump to latest message, which MessageList follows to the bottom. */
  jumpedToLatest: number
  /** Your saved prompts, by name. */
  prompts: SavedPrompt[]
  /** Your personas, by name. */
  personas: Persona[]
  /** Your projects (8.6), by name. */
  projects: Project[]
  /** The project Settings opens with its editor showing (⌘K's Project settings…), until it shows. */
  projectToEdit: string | null
  /** The project or folder the sidebar shows the chats of (8.7), kept until you clear it. */
  chatFilter: ChatFilter | null
  /** The model ⌘K's "Ask <model> ›" asks (8.15e), set by Tab on a model. */
  askModel: ModelRef | null
  /** The setting Settings scrolls to and highlights, by label (8.15f), until it has. */
  settingToShow: string | null
  /** The page Settings shows (12.20), kept until pockagent quits. */
  settingsPage: SettingsPageId
  /**
   * What's typed in Settings' search (27 December 2026). Going to a page or a setting empties it,
   * in the same render, so what you went to isn't hidden under the results.
   */
  settingsQuery: string
  /** The setting whose choices ⌘K lists (8.15f), by label. */
  settingChoice: string | null
  /**
   * A second model that answers each message too, side by side (6.9), per chat ('' for a new
   * one), until you turn it off. Only for this session.
   */
  alongside: Record<string, ModelRef>
  /** Your memory: facts sent with every chat that uses it, oldest first. */
  memories: Memory[]
  /** The "Remember" box is open, with this text to start from. */
  remembering: { text: string } | null
  /** What's pinned to each chat that's been opened, oldest first. */
  pins: Record<string, Pin[]>
  /** The pin open to read and edit, or a new note being pinned (`pinId` null), in a chat. */
  pinEditor: { chatId: string; pinId: string | null } | null
  /**
   * Text selected in another app (the "Act on selected text" shortcut), and the chat its action
   * went to, once you've picked one. `replaces` when ↩ should paste the reply over the selection.
   * Cleared once the reply replaces it, or the window opens again, since the selection is then
   * gone or somewhere else.
   */
  selection: { text: string; chatId: string | null; replaces: boolean } | null
  /** The window is shrunk to the compact answer view (components/QuickView.tsx). */
  quick: boolean
  /**
   * What the answer view shows once you've asked or picked an action: what you asked for, and its
   * chat, once main has started it. `replaces` when ↩ pastes the reply over the selection. `shot`:
   * the ⌃⌥S screenshot it asks about, as sent, with a `data:` address for its thumbnail.
   */
  quickChat: {
    chatId: string | null
    asked: string
    replaces: boolean
    shot?: { image: AttachmentInput; url: string }
  } | null
  /**
   * ⌃⌥S's screenshot, for the answer view to ask about, until you ask, open it in the window or
   * leave the view. It shows at once (`shot`, from the original); `shrunk` is it scaled down to
   * what models use (shrinkImage), which ↩ and ⌘O wait for. Shrinking can take seconds.
   */
  quickShot: { shot: DraftAttachment; shrunk: Promise<AttachmentInput> } | null
  /** What's typed in the answer view's box, kept here so a failed ask puts it back. */
  quickQuestion: string
  /** The model picked in the answer view for this one question, or null for Settings' (quickStart). */
  quickModel: ModelRef | null
  /** The chat you deleted last, for "Reopen deleted chat". Cleared once it's back. */
  deletedChat: Chat | null
  /** ⌘F's find bar is open over the chat. Opening another chat closes it. */
  findOpen: boolean
  /** The message holding ⌘F's current match, which MessageList keeps on the page so it can be shown. */
  foundMessageId: string | null
  /** The message picked with ⌥↑ or ⌥↓ in the open chat. MessageList gives it the keyboard. */
  selectedMessageId: string | null
  /** The thoughts, tool calls and summaries you opened, by `foldKey`. See shared/open-folds.ts. */
  openFolds: OpenFolds
  /** Asks one of your messages in the open chat to start editing: ⌘K's Edit last message, or E. */
  editRequested: string | null
  /**
   * ⌘K's Review changes or Undo changes (/diff, /undo) for a reply's Changed row (9.16), which
   * does it once the reply is on screen.
   */
  changesRequest: { messageId: string; action: 'review' | 'undo' } | null
  /** What the mode chip shows, for ⌘K's mode commands (shared/command-context.ts). */
  modeChip: { plain: boolean; mode: HarnessMode } | null
  /** Each chat's side question (/btw) and its answer so far, shown above the composer. */
  asides: Record<string, Aside>
  /** Settings shows the add-key form. openSettings sets it, so it's never left over from last time. */
  addingKey: boolean
  /** The recorded requests (core/ai/recorder.ts), without their contents, loaded while the inspector is open. */
  requests: RequestSummary[]
  /** The request the inspector shows. It stays put as others arrive; null until there's one to show. */
  inspectedRequestId: string | null
  /** That request in full. */
  inspectedRequest: RecordedRequest | null
  /** Inspect was pressed on a reply that wasn't recorded, so the inspector says so. */
  unrecordedReply: boolean
}

interface Actions {
  /** Loads everything and starts listening to main. Call once, from main.tsx. */
  init(): Promise<void>
  /**
   * Opens a chat, or a new one with null. `how` is 'step' for ⌃Tab and ⌥⌘↑/↓, whose run is one stop
   * in Back's history, and 'history' for Back and Forward themselves, which add none.
   */
  openChat(chatId: string | null, how?: 'step' | 'history'): Promise<void>
  /** Back (-1) or Forward (1) through the chats you've opened (11.9). */
  goThroughHistory(step: 1 | -1): void
  /**
   * Archives chats with no message for Settings' time (11.13), with Undo: once a day when the
   * window shows, or now with `now` (the setting just changed).
   */
  autoArchive(now?: boolean): void
  /** Opens the next chat in the order you used them (`step` 1), or the one before (-1). */
  cycleChats(step: 1 | -1): void
  /** Ends a ⌃Tab once you let go of its modifier keys. */
  endChatCycle(): void
  setView(view: View): void
  /** Opens Settings, with the add-key form showing if `addingKey`. Closes ⌘K. */
  openSettings(addingKey?: boolean): void
  /** Goes to one of Settings' pages (12.20). */
  setSettingsPage(page: SettingsPageId): void
  setSettingsQuery(query: string): void
  /** Opens Settings with a saved prompt's editor showing (⌘K's actions), or null once it shows. */
  editPrompt(promptId: string | null): void
  /** Opens Settings with a project's editor showing (8.6), or null once it shows. */
  editProject(projectId: string | null): void
  /** Starts a new chat in a project: linked to its folder, with its model, thinking and persona. */
  newChatInProject(projectId: string): Promise<void>
  /**
   * A new chat linked to `folder` (⌘K's New chat in folder), starting from Settings' model,
   * persona and thinking rather than what an unsent new chat had, then the folder's project's.
   */
  newChatInFolder(folder: string): Promise<void>
  /** Shows only one project's or folder's chats in the sidebar (8.7), or all of them (null). */
  setChatFilter(filter: ChatFilter | null): void
  /** Opens Settings at a setting's row, highlighted (8.15f), or null once it's shown. */
  showSetting(label: string | null): void
  /** Opens ⌘K's list of a setting's choices (8.15f). */
  chooseSetting(label: string): void
  /** Opens ⌘K's "Ask <model> ›" for `model` (8.15e), with `query` typed if given. */
  askWith(model: ModelRef, query?: string): void
  setAddingKey(adding: boolean): void
  /** Opens the inspector at the request behind `messageId`, or the newest one. Closes ⌘K. */
  openInspector(messageId?: string): void
  /** Opens the usage dashboard. Closes ⌘K. */
  openUsage(): void
  /** Opens the tool log (9.3), at one chat's runs and a call in it when given; null clears that. */
  openToolLog(focus: { chatId: string; toolCallId?: string } | null): void
  inspectRequest(requestId: string): void
  /** Lets go of the recorded requests once the inspector closes, so none stay in the UI. */
  forgetRequests(): void
  /** Shows or hides the expanded window's sidebar. */
  toggleSidebar(): void
  /** Shows the sidebar with its search box focused (⌥⌘F). */
  searchChats(): void
  /** Opens ⌘K, or switches it to one of its lists if `page` is given. */
  /** Opens ⌘K, on `page` if given, about `messageId` for a page that takes one (Export…). */
  openPalette(page?: PalettePage | null, query?: string, messageId?: string): void
  closePalette(): void
  togglePalette(): void
  setModel(model: ModelRef): Promise<void>
  /** Links the chat on screen to a folder (8.1), or a new chat before its first message; null unlinks. */
  setFolder(folder: string | null): Promise<void>
  /** Sets how hard the chat on screen's model thinks first, or a new chat's. */
  setReasoning(reasoning: ReasoningLevel): Promise<void>
  /**
   * Gives the chat on screen (or a new chat) a persona's system prompt, model and level, or takes
   * its persona off (null). A toast says what changed, with Undo.
   */
  setPersona(personaId: string | null): Promise<void>
  /** Has a second model answer the chat on screen's messages too, side by side, or stops (null). */
  setAlongside(model: ModelRef | null): void
  /** Opens the "Remember" box with `text` to trim into a fact, or closes it (null). */
  setRemembering(text: string | null): void
  /** Turns memory on or off for the chat on screen. */
  setUsesMemory(usesMemory: boolean): Promise<void>
  /** Turns the chat's web search on or off (9.4), or the new chat's before it's created. */
  setWebSearch(webSearch: boolean): Promise<void>
  /** Turns a tool group on or off for the chat on screen (12.22), or `null` back to its model's; or the new chat's. */
  setTool(group: ToolGroup, on: boolean | null): Promise<void>
  /** Turns an MCP server off or on for the chat on screen (9.6), or the new chat before it's created. */
  setMcpOff(serverId: string, off: boolean): Promise<void>
  /** Lets Claude Code work in the chat's folder with its tools, or not (9.12); or the new chat's. */
  setWorksInFolder(worksInFolder: boolean): Promise<void>
  /** The chat's mode while the harness works in its folder; or the new chat's. Null for the default. */
  setHarnessMode(mode: HarnessMode | null): Promise<void>
  /** A new chat with the messages up to and including `message`, opened. */
  forkFrom(message: Message): Promise<void>
  /** A new chat from a summary of the chat on screen, which is archived; opened. */
  moveToNewChat(): Promise<void>
  /** Pins a copy of a message's text to its chat. */
  pinMessage(message: Message): Promise<void>
  /** Takes a pin off its chat, with Undo. */
  unpin(pin: Pin): Promise<void>
  /** Opens a pin to read and edit (or a new note, with null) in the chat on screen, or closes it. */
  setPinEditor(editor: State['pinEditor']): void
  /** Gives the chat on screen its own system prompt, or null to use your custom instructions. */
  setSystemPrompt(systemPrompt: string | null): Promise<void>
  /**
   * Puts a saved prompt in the composer with what's there: its text, with its placeholders filled
   * in (what you'd typed goes where `{{selection}}` is, or after the prompt), and files. Switches the chat to its model
   * and gives the chat its system prompt, when it has them. Nothing is sent.
   */
  runPrompt(prompt: SavedPrompt): Promise<void>
  /**
   * Asks a quick question in a new chat, for the answer view, and opens that chat. With ⌃⌥S's
   * screenshot waiting, the question is about it, and the shot goes with it.
   */
  /** `mask`: send it with its secrets masked (lib/secrets.ts). */
  askQuick(question: string, mask?: boolean): Promise<void>
  setQuickQuestion(question: string): void
  /** Picks the model for this one quick answer, or null for Settings'. */
  setQuickModel(model: ModelRef | null): void
  /**
   * ⌘O on ⌃⌥S's screenshot: the shot and what you'd typed go to a new chat's composer in the usual
   * window, to write more before sending.
   */
  openQuickShot(question: string): Promise<void>
  /**
   * Sends the selection to a new chat with what you picked to do with it: a built-in action or a
   * saved prompt (with its model, system prompt and files). Main writes the message.
   */
  /** `mask`: send the selection with its secrets masked (lib/secrets.ts). */
  actOnSelection(choice: SelectionChoice, mask?: boolean): Promise<void>
  /** Opens or closes the "System prompt…" dialog. Opening closes ⌘K. */
  setSystemPromptOpen(open: boolean): void
  /** Opens or closes "Link code…". Opening closes ⌘K. */
  setLinkCodeOpen(open: boolean): void
  /** Shows or hides the recovery code. Showing it closes ⌘K. */
  setRecoveryCodeOpen(open: false | 'show' | 'new'): void
  /** Opens the folder picker on a folder in a chat's draft, or closes it (null). */
  setFolderPicker(picker: { draft: string; key: number } | null): void
  /** Shows what the model reads of an attachment, or closes it (null). */
  showAttachmentText(shown: AttachmentText | null): void
  /** Opens What's new for an update (13.4), or closes it. */
  showWhatsNew(update: { version: string; from: string } | null): void
  /** Opens the form that names a draft recording's speakers (8.14), or closes it (null). */
  nameSpeakers(naming: { to: string | null; key: number } | null): void
  setImporting(importing: ImportSummary | null): void
  setRestoring(restoring: BackupChoice[] | null): void
  setChatSelection(selection: ChatSelection): void
  /** Archives several chats, or takes them out of Done (11.8), with one Undo. */
  archiveChats(chats: Chat[], archived: boolean): void
  /**
   * Snoozes chats until `until` (shared/snooze.ts), or with null brings snoozed ones back now, at
   * the top, with one Undo.
   */
  snoozeChats(chats: Chat[], until: number | null): void
  /** Opens ⌘K's Snooze for these chats, a row's or a selection's, not the chat on screen. */
  snoozeWith(chats: Chat[]): void
  /**
   * Bookmarks several chats, after the bookmarked ones in the order given, or takes their bookmarks
   * off, with one Undo.
   */
  bookmarkChats(chats: Chat[], on: boolean): void
  /** Deletes several chats (11.8, Delete all chats), with one Undo. */
  deleteChats(chats: Chat[]): void
  /** Switches provider, picking the model you last used with it (or its best one). */
  setProvider(providerId: ProviderId): Promise<void>
  /** Sends to the chat on screen, or to `to`. A null chat is a new one, saved now. */
  /** `format`: the shape the reply has to fit, from the draft's saved prompt. */
  send(text: string, attachments: AttachmentInput[], to?: string | null, format?: ReplyFormat | null): Promise<void>
  /** Forgets the text selected in another app, once its reply has replaced it. */
  forgetSelection(): void
  updateDraft(chatId: string | null, change: (draft: Draft) => Draft): void
  /** Queues a message to send when the chat's reply finishes, joined to any already queued. */
  queueMessage(chatId: string, draft: Draft): void
  /** Puts the queued message back in the composer, unsent. */
  unqueueMessage(chatId: string): void
  /**
   * Sends `text` into the chat's running reply, before its next step (9.5). Resolves to false when
   * it couldn't (the reply had ended), so the caller queues it instead.
   */
  steer(chatId: string, text: string): Promise<boolean>
  /** Moves a chat out of the list, with Undo. Archiving the open chat starts a new one. */
  archive(chat: Chat): void
  /** Brings an archived chat back to the list, with Undo. */
  unarchive(chat: Chat): void
  /** Bookmarks a chat, at the end of Bookmarks' chats (⌘B), with Undo. */
  bookmarkChat(chat: Chat): void
  /** Takes a chat's bookmark off, with Undo, which puts it back where it was. */
  unbookmarkChat(chat: Chat): void
  /** Calls a tag something else on every chat (11.2), keeping the sidebar on it if it showed it. */
  renameTag(from: string, to: string): void
  /** Takes a tag off every chat, with Undo. */
  deleteTag(tag: string): void
  /** Deletes a chat, with Undo. Deleting the open chat starts a new one. */
  deleteChat(chat: Chat): void
  /** Brings back a deleted chat, opening it if `open`. */
  restoreChat(chat: Chat, open: boolean): Promise<void>
  /**
   * Opens a new temporary chat (⇧⌘N), leaving the one on screen. In a temporary chat it takes you
   * back out: an unsent one turns ordinary, and one with messages is left for an ordinary new chat.
   * With `leave: false` (the menu bar's) it never does: an unsent one stays, and one with messages
   * is left for a new temporary one.
   */
  newTemporaryChat(options?: { leave?: boolean }): void
  /** Makes the new chat temporary or not: the header's toggle. */
  setDraftTemporary(temporary: boolean): void
  /** Saves a temporary chat for good, so it's an ordinary chat from now on. */
  keepChat(chat: Chat): Promise<void>
  /**
   * Selects the message before (-1) or after (1) the selected one; from none, -1 picks the last.
   * Going past the last message goes back to the composer.
   */
  selectMessage(step: 1 | -1): void
  /** Selects a message in the open chat, bringing it into view, as ⌥↑ does. */
  showMessage(messageId: string): void
  /** Scrolls the open chat to its latest message (`jumpedToLatest`). */
  jumpToLatest(): void
  /** Opens the find bar, or gives it the keyboard again if it's open. */
  openFind(): void
  /** Closes the find bar and gives the keyboard back to the composer. */
  closeFind(): void
  setFoundMessage(messageId: string | null): void
  setFoldOpen(key: string, open: boolean): void
  /** Clears the selected message, giving the keyboard back to the composer if `focus`. */
  clearSelectedMessage(focus: boolean): void
  /** Starts or stops a request to edit the open chat's last message. */
  setEditRequested(messageId: string | null): void
  /** Shows the reply and asks its Changed row to open Review or to Undo; null once it has. */
  requestChanges(request: { messageId: string; action: 'review' | 'undo' } | null): void
  setModeChip(shown: { plain: boolean; mode: HarnessMode } | null): void
  /** Asks the chat's model a side question (/btw); another replaces the chat's last. */
  askAside(chatId: string, question: string): Promise<void>
  /** Closes the chat's side question, stopping it if it's still answering. */
  closeAside(chatId: string): void
  dismissClipboardOffer(): void
  /** Hides the chat's context warning until it gets worse. */
  dismissWarning(chatId: string, level: ContextSize['level']): void
  focusComposer(): void
  /** Goes to a step of the welcome (12.16), or leaves it with null. */
  setWelcome(step: WelcomeStep | null): void
  /**
   * Opens a connection to the provider you're about to ask (12.15): the open chat's model, a new
   * chat's, or the quick answer's. When the window opens, and as you type (`typing`), at most
   * every 10 s, since main does nothing while one is open anyway.
   */
  warmUp(typing?: boolean): void
  /** Remembers something picked in ⌘K (`pickKey`), so it ranks higher next time. */
  addPick(key: string): void
}

/**
 * The composer's text box (ComposerEditor.tsx), as the app uses it: what it used of the textarea
 * it replaced. Set through `composerRef`, so opening a chat or showing the window can focus it.
 */
export interface ComposerInput {
  /** Where its text is edited: the target of its key and input events. */
  readonly element: HTMLElement
  readonly value: string
  readonly selectionStart: number
  readonly selectionEnd: number
  setSelectionRange(start: number, end: number): void
  focus(): void
  /** Whether ↓ (or ↑) would take the caret off its line, rather than along a wrapped one. */
  leavesLine(down: boolean): boolean
  /** Makes the text as it is one ⌘Z back to `text`, when changes left out of undo led to it. */
  undoBackTo(text: string): void
  /** Puts `insert` in place of `from`–`to` and selects `selectStart`–`selectEnd`, as typing. */
  replace(from: number, to: number, insert: string, selectStart: number, selectEnd: number): void
}

let composerInput: ComposerInput | null = null

/**
 * How ⌘Z should take back the app's next change to a chat's draft (ComposerEditor.tsx). Each
 * change the app makes (a recalled message, a menu's pick, a pasted chat link) is one ⌘Z, but
 * dictation's words come in many changes as you speak: those stay out of undo (`skip`), and the
 * last one is one ⌘Z back to the text from before you spoke (`from`).
 */
export type ComposerUndo = { kind: 'skip' } | { kind: 'from'; text: string }
let nextUndo: { draft: string; text: string; undo: ComposerUndo } | null = null
/**
 * Says how ⌘Z takes back the next change to the draft of `chatId` (null for the new chat), the one
 * that makes its text `text`. A change that doesn't happen (the same text again) leaves it unused,
 * and the next change, to other text, isn't this one, so it's dropped there.
 */
export const undoNextChange = (chatId: string | null, text: string, undo: ComposerUndo): void => {
  nextUndo = { draft: chatId ?? '', text, undo }
}
/** Takes what undoNextChange said for the draft `draft` (a chat's id, '' for the new chat). */
export const takeUndo = (draft: string, text: string): ComposerUndo | null => {
  const taken = nextUndo?.draft === draft && nextUndo.text === text ? nextUndo.undo : null
  nextUndo = null
  return taken
}
/**
 * Where a new bookmark is found, for its toast: " ⌘B finds it.", or ⌘K's way when Bookmarks… has
 * no keys.
 */
export function bookmarksHint(): string {
  const keys = useStore.getState().settings?.windowShortcuts.bookmarks
  return keys ? ` ${formatShortcut(keys)} finds it.` : ' ⌘K → Bookmarks… finds it.'
}

export const composerRef = (input: ComposerInput | null): void => {
  composerInput = input
}
export const composerElement = (): ComposerInput | null => composerInput

/** Whether `target` is in the composer with something written in it: you're mid-message. */
export const typingInComposer = (target: EventTarget | null): boolean =>
  !!composerInput &&
  target instanceof Node &&
  composerInput.element.contains(target) &&
  composerInput.value.trim() !== ''

/** Opens or closes the composer's model menu (ModelPicker), so ⇧⌘M can; null while none is on screen. */
let modelMenuToggle: (() => void) | null = null
export const modelMenuRef = (toggle: (() => void) | null): void => {
  modelMenuToggle = toggle
}
export const composerModelMenu = (): (() => void) | null => modelMenuToggle

/** The find bar's text box, so ⌘F can focus it again while it's open. */
let findInput: HTMLInputElement | null = null
export const findInputRef = (element: HTMLInputElement | null): void => {
  findInput = element
}

export type StoreState = State & Actions

/** `record` with what was under `from` moved to `to`. */
function moveKey<T>(record: Record<string, T>, from: string, to: string): Record<string, T> {
  if (!(from in record)) return record
  const { [from]: value, ...rest } = record
  return { ...rest, [to]: value! }
}

/**
 * Says what setting up a chat's new worktree did (15.1b), once, as it's made: a project's files
 * copied in and its command run, or that the command failed, with the end of what it printed.
 */
function announceSetUp(before: Chat[], after: Chat[]): void {
  for (const chat of after) {
    const tree = chat.worktree
    if (!tree || toMake(tree) || tree === 'new' || !tree.setup) continue
    // Made now: it was still to make (new, or removed when the chat was done, 15.3).
    const was = before.find((c) => c.id === chat.id)?.worktree
    if (was === undefined || !toMake(was)) continue
    const { text, failed } = setupSummary(tree.setup)
    if (failed)
      toast.error(`Setting up ${tree.branch} failed`, {
        description: [text, tree.setup.output?.split('\n').slice(-3).join('\n')].filter(Boolean).join('\n'),
      })
    else toast(`Worktree ready on ${tree.branch}`, { description: text })
  }
}

export const useStore = create<StoreState>()((set, get) => {
  // Chats that didn't change keep their objects (and the list its own, when none did), so the
  // sidebar redraws only the rows that did: it reloads on every chats-changed, a few times a reply.
  const loadChats = async (): Promise<void> => {
    const chats = await api.chats.list()
    const before = get().chats
    set((s) => ({ chats: keepUnchanged(s.chats, chats) }))
    announceSetUp(before, chats)
  }
  const loadPrompts = async (): Promise<void> => set({ prompts: await api.prompts.list() })
  const loadPersonas = async (): Promise<void> => set({ personas: await api.personas.list() })
  const loadProjects = async (): Promise<void> => set({ projects: await api.projects.list() })
  const loadMemories = async (): Promise<void> => set({ memories: await api.memory.list() })
  const loadMcpServers = async (): Promise<void> => set({ mcpServers: await api.mcp.list() })

  /**
   * A message that starts "remember …" keeps the rest as a fact (rememberedFact), with Undo. The
   * message is still sent as you wrote it.
   */
  const rememberFrom = (text: string): void => {
    const fact = rememberedFact(text)
    if (!fact) return
    api.memory.add(fact).then((memory) => {
      toast(`Remembered “${fact}”.`, {
        action: { label: 'Undo', onClick: () => reportErrors(api.memory.delete(memory.id)) },
      })
    }, reportErrors)
  }

  /** The chats that link the open chat in (8.4), for Chat info and ⌘K. */
  const loadLinkedFrom = async (chatId: string): Promise<void> => {
    const linkedFrom = await api.chats.linkedFrom(chatId)
    set((s) => ({ linkedFrom: { ...s.linkedFrom, [chatId]: linkedFrom } }))
  }
  const loadPins = async (chatId: string): Promise<void> => {
    const pins = await api.pins.list(chatId)
    set((s) => ({ pins: { ...s.pins, [chatId]: pins } }))
  }
  const loadProviders = async (): Promise<void> => {
    const [providers, models, defaultModel] = await Promise.all([
      api.providers.list(),
      api.providers.models(),
      api.providers.defaultModel(),
    ])
    // A first run, with nothing connected: the welcome walks you through (12.16).
    const firstLoad = !providersLoaded
    providersLoaded = true
    set({ providers, models, defaultModel, ...(firstLoad && !hasAnyProvider(providers) ? { welcome: 'connect' } : {}) })
  }
  /** Fetches the inspected request in full when it's a new one, or still streaming. */
  const loadInspected = async (): Promise<void> => {
    const { inspectedRequestId: id, inspectedRequest: loaded, requests } = get()
    if (!id) return set({ inspectedRequest: null })
    if (loaded?.id === id && loaded.duration !== undefined) return
    // Pushed out of the last 50: keep showing the copy we have.
    if (!requests.some((r) => r.id === id)) return
    const request = await api.inspector.get(id)
    if (get().inspectedRequestId === id) set({ inspectedRequest: request })
  }
  /** Something was recorded, or a request grew. Opened before anything was, the first to arrive is shown. */
  const reloadRequests = async (): Promise<void> => {
    const requests = await api.inspector.list()
    const { inspectedRequestId, unrecordedReply } = get()
    if (requests.length === 0) return set({ requests, inspectedRequestId: null, inspectedRequest: null })
    set({ requests, inspectedRequestId: inspectedRequestId ?? (unrecordedReply ? null : openingRequest(requests)) })
    await loadInspected()
  }
  const loadMessages = async (chatId: string): Promise<void> => {
    const messages = await api.messages.list(chatId)
    set((s) => ({ messages: { ...s.messages, [chatId]: messages } }))
  }
  /** Drops the messages of chats you haven't opened lately (`chatsToKeep`), so memory doesn't grow all session. */
  const forgetUnusedChats = (): void =>
    set((s) => {
      const loaded = Object.keys(s.messages)
      const needed = [
        s.currentChatId,
        s.quickChat?.chatId,
        ...Object.keys(s.queued),
        ...loaded.filter((id) => isBusy(s.statuses[id])),
      ]
      const keep = chatsToKeep(loaded, s.recentChatIds, needed)
      return keep.length === loaded.length
        ? {}
        : { messages: Object.fromEntries(keep.map((id) => [id, s.messages[id]!])) }
    })
  /** Chats being fetched again because streamed updates went missing; once at a time is enough. */
  const resyncing = new Set<string>()
  const resync = (chatId: string): void => {
    if (resyncing.has(chatId)) return
    resyncing.add(chatId)
    void loadMessages(chatId).finally(() => resyncing.delete(chatId))
  }

  /** Applies `change` to one chat's loaded messages; chats that aren't loaded are skipped. */
  const updateMessages = (chatId: string, change: (messages: Message[]) => Message[]): void =>
    set((s) => {
      const current = s.messages[chatId]
      return current ? { messages: { ...s.messages, [chatId]: change(current) } } : {}
    })

  const takeQueued = (chatId: string): QueuedMessage | undefined => {
    const queued = get().queued[chatId]
    if (queued) set((s) => ({ queued: Object.fromEntries(Object.entries(s.queued).filter(([id]) => id !== chatId)) }))
    return queued
  }
  /** Puts a draft back in front of what's in the composer. */
  const handBack = (chatId: string, draft: Draft): void =>
    get().updateDraft(chatId, (current) => joinDrafts(draft, current))
  /** The chat is free: send what's queued in it, or hand it back if the reply was stopped or failed. */
  const releaseQueued = (chatId: string): void => {
    const queued = takeQueued(chatId)
    if (!queued) return
    // Stopped by sleep (12.26), it carries on when the Mac wakes: the message waits for that.
    if (waitsForWake(get().messages[chatId] ?? [])) return set((s) => ({ queued: { ...s.queued, [chatId]: queued } }))
    if (!sendsQueued(get().messages[chatId] ?? [], queued.at)) {
      handBack(chatId, queued)
      const title = get().chats.find((c) => c.id === chatId)?.title
      const where = chatId === get().currentChatId || !title ? 'the composer' : `the composer of “${title}”`
      toast(`The reply didn’t finish, so your queued message is back in ${where}.`)
      return
    }
    api.messages
      .send(
        chatId,
        queued.text,
        queued.attachments.map((a) => a.input),
        undefined,
        queued.format ?? null,
      )
      .then(() => revokeUrls(queued.attachments))
      .catch((error: Error) => {
        toast.error(error.message)
        handBack(chatId, queued)
      })
  }

  /**
   * A new chat's draft with what Settings' persona fills in written into it, before you change
   * part of it yourself, so the rest of the persona's settings stay.
   */
  const settledDraft = (): Pick<State, 'draftModel' | 'draftSystemPrompt' | 'draftReasoning' | 'draftPersonaId'> => {
    const start = newChatStart(get())
    return {
      draftModel: start.model,
      draftSystemPrompt: start.systemPrompt,
      draftReasoning: start.reasoning ?? null,
      draftPersonaId: start.personaId ?? null,
    }
  }

  /**
   * Starts the answer view's chat and opens it, so the chat commands (copy, paste, stop) act on
   * it. Resolves to the chat, or null if you've asked something else meanwhile. On an error the
   * view goes back to where it was.
   */
  const startQuick = async (
    quickChat: NonNullable<State['quickChat']>,
    start: () => Promise<string>,
  ): Promise<string | null> => {
    let chatId: string
    try {
      chatId = await start()
    } catch (error) {
      if (get().quickChat === quickChat) set({ quickChat: null })
      throw error
    }
    if (get().quickChat !== quickChat) return null
    set({ quickChat: { ...quickChat, chatId } })
    await get().openChat(chatId)
    return chatId
  }

  /**
   * Ends a temporary chat you've left: it's deleted, and main erases it for good once Undo has had
   * its time (core/storage/with-temporary-chats.ts). Undo opens it again.
   */
  const leaveTemporary = (chat: Chat): void => {
    // A message queued behind its reply has nowhere to go.
    takeQueued(chat.id)
    reportErrors(api.chats.delete(chat.id))
    toast('Temporary chat deleted.', {
      action: { label: 'Undo', onClick: () => reportErrors(get().restoreChat(chat, true)) },
    })
  }

  /** Replaces the answer view's screenshot, letting go of the old one's thumbnail. */
  const setQuickShot = (quickShot: State['quickShot']): void => {
    const old = get().quickShot
    if (old && old !== quickShot) revokeUrls([old.shot])
    set({ quickShot })
  }

  /** A new chat's model, remembering the one it replaces as the store does a chat's. */
  const draftModelSet = (model: ModelRef): Pick<State, 'draftModel' | 'draftPreviousModel'> => {
    const before = currentModel(get())
    const replaced = before && !sameModel(before, model) ? before : null
    return { draftModel: model, draftPreviousModel: replaced ?? get().draftPreviousModel }
  }

  /** Sets a chat's model, or a new chat's (null) before its first message. */
  const setModelOf = async (chatId: string | null, model: ModelRef): Promise<void> => {
    if (chatId) await api.chats.setModel(chatId, model)
    else set(draftModelSet(model))
  }
  /** Gives a chat its own system prompt, or null to use your custom instructions. */
  const setSystemPromptOf = async (chatId: string | null, systemPrompt: string | null): Promise<void> => {
    if (chatId) await api.chats.setSystemPrompt(chatId, systemPrompt)
    // Your own system prompt isn't the persona's.
    else set({ ...settledDraft(), draftSystemPrompt: systemPrompt, draftPersonaId: null })
  }

  /**
   * Gives the new chat what a new chat in `project` starts with (8.6): its persona, model and
   * thinking. A toast says so when there's any.
   */
  const draftInProject = (project: Project): void => {
    const { personas, models } = get()
    const { settings, missingModel } = projectSettings(project, personas, models)
    if (missingModel) toast.error(`${missingModel.modelId} isn’t available, so the chat keeps its model.`)
    const parts = [settings.personaId && 'persona', settings.model && 'model', settings.reasoning && 'thinking'].filter(
      (part): part is string => !!part,
    )
    if (parts.length === 0) return
    set({
      ...settledDraft(),
      ...(settings.personaId
        ? { draftPersonaId: settings.personaId, draftSystemPrompt: settings.systemPrompt ?? null }
        : {}),
      ...(settings.model ? draftModelSet(settings.model) : {}),
      ...(settings.reasoning ? { draftReasoning: settings.reasoning } : {}),
    })
    toast(`New chat in “${project.name}”, with its ${listOf(parts)}.`)
  }

  /** What picking a persona (or none) changes, on `chatId` or the new chat, and Undo for it. */
  const setPersonaOf = async (chatId: string | null, personaId: string | null): Promise<void> => {
    const { personas, models } = get()
    const persona = findPersona(personas, personaId)
    const { settings, missingModel } = personaSettings(persona, models)
    if (missingModel) toast.error(`${missingModel.modelId} isn’t available, so the chat keeps its model.`)
    const chat = chatId ? get().chats.find((c) => c.id === chatId) : null
    let undo: () => Promise<void> | void
    if (chatId && chat) {
      const before = settingsBefore(chatSettings(chat), settings)
      await api.chats.configure(chatId, settings)
      undo = () => api.chats.configure(chatId, before)
    } else {
      const before = settledDraft()
      set({
        ...before,
        draftPersonaId: settings.personaId ?? null,
        draftSystemPrompt: settings.systemPrompt ?? null,
        ...(settings.model ? draftModelSet(settings.model) : {}),
        ...(settings.reasoning ? { draftReasoning: settings.reasoning } : {}),
      })
      // A new chat that has since been saved took the draft with it; there's nothing to put back.
      undo = () => void (!get().currentChatId && set(before))
    }
    const said = persona
      ? `“${persona.name}”: its system prompt${settings.model ? ', model' : ''}${settings.reasoning ? ', thinking level' : ''}.`
      : 'No persona: back to your custom instructions.'
    toast(said, { action: { label: 'Undo', onClick: () => reportErrors(Promise.resolve(undo())) } })
  }

  /**
   * Sets a saved prompt's model and system prompt on `chatId` (null: the new chat), when it has
   * them, and fetches its files. A toast says what changed, since the system prompt doesn't show
   * anywhere, and Undo puts the chat back as it was.
   */
  const applyPrompt = async (chatId: string | null, prompt: SavedPrompt): Promise<AttachmentInput[]> => {
    const files = await api.prompts.files(prompt.id).catch((error: Error) => {
      toast.error(error.message)
      return []
    })
    const chat = chatId ? get().chats.find((c) => c.id === chatId) : null
    const before = chat ? { model: chat.model, systemPrompt: chat.systemPrompt } : null
    const draftBefore = settledDraft()
    const changed: string[] = []
    let modelChanged = false
    if (prompt.model) {
      const model = availableModel(get().models, prompt.model)
      if (model) {
        await setModelOf(chatId, prompt.model)
        changed.push(model.name)
        modelChanged = true
      } else {
        toast.error(`${prompt.model.modelId} isn’t available, so the chat keeps its model.`)
      }
    }
    if (prompt.systemPrompt !== null) {
      await setSystemPromptOf(chatId, prompt.systemPrompt)
      changed.push('its system prompt')
    }
    if (changed.length === 0) return files
    const undo = async (): Promise<void> => {
      // A new chat that has since been saved took the draft with it; there's nothing to put back.
      if (!chatId && get().currentChatId) return
      if (!chatId || !before) return set(draftBefore)
      if (modelChanged) await api.chats.setModel(chatId, before.model)
      if (prompt.systemPrompt !== null) await api.chats.setSystemPrompt(chatId, before.systemPrompt)
    }
    toast(`“${prompt.name}”: ${changed.join(' and ')}.`, {
      action: { label: 'Undo', onClick: () => reportErrors(undo()) },
    })
    return files
  }

  /**
   * Applies a frame's worth of streamed updates in one go, so React renders once for all of them.
   * A chat whose updates have a gap is fetched again.
   */
  const applyDeltas = (events: MessageDelta[]): void => {
    const missed = new Set<string>()
    set((s) => {
      const messages = { ...s.messages }
      for (const event of events) {
        const list = messages[event.chatId]
        if (!list || missed.has(event.chatId)) continue
        messages[event.chatId] = list.map((m) => {
          if (m.id !== event.messageId) return m
          const next = applyDelta(m, event.seq, event.update)
          if (!next) missed.add(event.chatId)
          return next ?? m
        })
      }
      return { messages }
    })
    for (const chatId of missed) resync(chatId)
  }
  const deltas = new Batcher(applyDeltas, (run) => requestAnimationFrame(run))

  const handleEvent = (event: AppEvent): void => {
    // Streamed text waits for the next frame. Anything else might depend on it (a reply's final
    // version, its status), so what's waiting goes first.
    if (event.type === 'message-delta') return deltas.push(event)
    deltas.flush()
    switch (event.type) {
      case 'message-added':
        updateMessages(event.message.chatId, (list) =>
          list.some((m) => m.id === event.message.id) ? list : [...list, event.message],
        )
        break
      case 'message-updated': {
        updateMessages(event.message.chatId, (list) => list.map((m) => (m.id === event.message.id ? event.message : m)))
        // The reply to a message you spoke is read aloud once it's done (10.4).
        const waiting = get().awaitingSpoken
        const reply = event.message
        if (
          waiting &&
          reply.role === 'assistant' &&
          reply.status !== 'streaming' &&
          reply.createdAt >= waiting.at &&
          (waiting.chatId === null || waiting.chatId === reply.chatId)
        ) {
          set({ awaitingSpoken: null })
          if (reply.status === 'complete' && get().settings?.readSpokenReplies) readAloud(reply.id, messageText(reply))
        }
        break
      }
      case 'messages-changed':
        if (get().messages[event.chatId]) void loadMessages(event.chatId)
        break
      case 'chats-changed': {
        void loadChats()
        // A message linking it may have been sent, or deleted, in another chat.
        const open = get().currentChatId
        if (open) void loadLinkedFrom(open)
        break
      }
      case 'context-size':
        set({ contextSize: { chatId: event.chatId, size: event.size } })
        break
      case 'aside': {
        // Not one whose card was closed, nor an earlier one a new question replaced.
        const { aside } = event
        if (asking.get(aside.chatId) !== aside.id) break
        set((s) => ({ asides: { ...s.asides, [aside.chatId]: aside } }))
        break
      }
      case 'mcp-changed':
        void loadMcpServers()
        break
      case 'steer-taken':
        set((s) => ({ steering: withoutKey(s.steering, event.chatId) }))
        break
      case 'search-suggestions':
        set((s) => ({ searchSuggestions: { ...s.searchSuggestions, [event.messageId]: event.html } }))
        break
      case 'steer-returned':
        // The reply ended before reading it: it goes now as a message of its own, or back to the
        // composer after a reply that stopped or failed, as a queued message does (9.5).
        set((s) => ({ steering: withoutKey(s.steering, event.chatId) }))
        if (event.send) get().queueMessage(event.chatId, { text: event.text, attachments: [] })
        else {
          handBack(event.chatId, { text: event.text, attachments: [] })
          toast('The reply didn’t finish, so what you sent between its steps is back in the composer.')
        }
        break
      case 'statuses':
        set({ statuses: event.statuses })
        // Something queued behind a reply goes once the chat is free.
        for (const chatId of Object.keys(get().queued)) {
          if (!isBusy(event.statuses[chatId])) releaseQueued(chatId)
        }
        break
      case 'mac-accent':
        set({ macAccent: event.colour })
        break
      case 'settings-changed': {
        const archiving = get().settings?.archiveChats
        set({ settings: event.settings })
        // A new time applies at once: archiving can be undone, so it doesn't ask first.
        if (archiving && archiving !== event.settings.archiveChats) get().autoArchive(true)
        void loadProviders()
        break
      }
      case 'providers-changed':
        void loadProviders()
        break
      case 'window-shown':
        // Opened again, you may have come from another app, so ↩ no longer replaces the selection
        // its action was for. A selection still waiting for an action (chatId null) stays, and so
        // does one when the window only got out of the way for a screenshot: it handed focus back
        // to the app the selection is in, and macOS's picker doesn't bring another one forward.
        set((s) => ({
          clipboardOffer: event.clipboard,
          selection: s.selection?.chatId && !event.back ? null : s.selection,
        }))
        get().focusComposer()
        get().autoArchive()
        get().warmUp()
        break
      case 'came-from':
        set({ cameFrom: event.cameFrom, cameFromApp: event.app })
        break
      case 'open-chat':
        void get().openChat(event.chatId)
        break
      case 'hotkey':
        if (event.command === 'toggle-window') set((s) => ({ hotkeyPresses: s.hotkeyPresses + 1 }))
        break
      case 'window-resizing':
        set({ resizing: true })
        holdResizing = event.hold === true
        clearTimeout(resizingTimer)
        resizingTimer = setTimeout(() => {
          holdResizing = false
          set({ resizing: false })
        }, 1000)
        break
      case 'window-resized':
        holdResizing = false
        clearTimeout(resizingTimer)
        set({ resizing: false })
        break
      case 'window-appearing': {
        clearTimeout(motionTimer)
        // With Reduce Motion the window only fades (main), so the content stays put.
        if (reducedMotion()) {
          set({ windowMotion: null })
          break
        }
        const { origin } = event
        // Opened again as it shrank to hide: it grows back from there.
        if (get().windowMotion?.phase === 'out') {
          set({ windowMotion: { phase: 'in', origin: null } })
          motionTimer = setTimeout(() => set({ windowMotion: null }), OPEN_MS)
          break
        }
        set({ windowMotion: { phase: 'from', origin } })
        afterNextFrame(() => {
          if (get().windowMotion?.phase !== 'from') return
          set({ windowMotion: { phase: 'in', origin } })
          motionTimer = setTimeout(() => set({ windowMotion: null }), OPEN_MS)
        })
        break
      }
      case 'window-hiding':
        clearTimeout(motionTimer)
        if (reducedMotion()) break
        set({ windowMotion: { phase: 'out', origin: null } })
        // Full size again once it's gone, should it show without growing.
        motionTimer = setTimeout(() => set({ windowMotion: null }), HIDE_MS * 2)
        break
      case 'window-mode': {
        // Leaving the answer view without asking (Esc, clicking away) lets go of ⌃⌥S's screenshot.
        if (!event.quick) setQuickShot(null)
        // Out of the answer view into the usual window (↩), or into it from the open window (12.27),
        // the new view appears faded out and fades in.
        const fadeIn = get().quick !== event.quick && get().resizing
        if (fadeIn) afterNextFrame(() => set({ resizing: false }))
        // The inspector and usage need the room, so collapsing the window goes back to the chat.
        set((s) => ({
          resizing: fadeIn || (holdResizing && s.resizing),
          expanded: event.expanded,
          // The expanded window has its own sidebar; collapsing doesn't bring the small one's modal back.
          sidebarModal: false,
          pinned: event.pinned,
          quick: event.quick,
          ...(!event.expanded && (s.view === 'inspector' || s.view === 'usage') ? { view: 'chat' as const } : {}),
        }))
        break
      }
      case 'update-status':
        set({ updateStatus: event.status })
        break
      case 'merges-changed':
        set({ merges: event.merges })
        break
      case 'carry-ons-changed':
        set({ carryOns: event.carryOns })
        break
      case 'toast':
        if (event.kind === 'error') toast.error(event.message)
        else toast(event.message)
        break
      case 'deep-link':
        void followDeepLink(event.link)
        break
      case 'quick-ask':
        setQuickShot(null)
        set({ selection: null, quickChat: null, quickQuestion: '', quickModel: null, palette: null })
        break
      case 'selection':
        setQuickShot(null)
        set({
          selection: { text: event.text, chatId: null, replaces: false },
          quickChat: null,
          quickModel: null,
          palette: null,
        })
        break
      case 'screenshot':
        setQuickShot({ shot: draftAttachment(event.image), shrunk: shrinkImage(event.image).catch(() => event.image) })
        set({ selection: null, quickChat: null, quickQuestion: '', quickModel: null, palette: null })
        break
      case 'personas-changed':
        void loadPersonas()
        break
      case 'projects-changed':
        void loadProjects()
        break
      case 'memory-changed':
        void loadMemories()
        break
      case 'pins-changed':
        if (event.chatId in get().pins || event.chatId === get().currentChatId) void loadPins(event.chatId)
        break
      case 'prompts-changed':
        void loadPrompts()
        break
      case 'requests-changed':
        if (get().view === 'inspector') void reloadRequests()
        break
    }
  }

  return {
    ready: false,
    settings: null,
    macAccent: null,
    providers: [],
    models: [],
    defaultModel: null,
    chats: [],
    statuses: {},
    currentChatId: null,
    recentChatIds: [],
    chatCycle: null,
    chatHistory: NO_HISTORY,
    autoArchivedAt: 0,
    draftModel: null,
    draftPreviousModel: null,
    draftFolder: null,
    draftWebSearch: null,
    draftTools: {},
    draftMcpOff: [],
    draftWorksInFolder: true,
    draftHarnessMode: null,
    mcpServers: [],
    toolLogFocus: null,
    home: '',
    draftSystemPrompt: null,
    draftReasoning: null,
    draftPersonaId: undefined,
    draftTemporary: false,
    systemPromptOpen: false,
    linkCodeOpen: false,
    linkedFrom: {},
    recoveryCodeOpen: false,
    folderPicker: null,
    attachmentText: null,
    updateStatus: null,
    merges: [],
    carryOns: [],
    whatsNew: null,
    namingSpeakers: null,
    importing: null,
    restoring: null,
    chatSelection: NO_SELECTION,
    snoozing: null,
    messages: {},
    contextSize: null,
    dismissedWarnings: {},
    scanProgress: {},
    view: 'chat',
    palette: null,
    expanded: false,
    resizing: false,
    welcome: null,
    hotkeyPresses: 0,
    windowMotion: null,
    pinned: false,
    sidebarHidden: false,
    sidebarModal: false,
    chatSearchWanted: false,
    clipboardOffer: null,
    cameFrom: null,
    cameFromApp: null,
    speakingId: null,
    awaitingSpoken: null,
    picks: {},
    promptToEdit: null,
    jumpedToLatest: 0,
    prompts: [],
    personas: [],
    projects: [],
    projectToEdit: null,
    chatFilter: null,
    askModel: null,
    settingToShow: null,
    settingsPage: 'providers',
    settingsQuery: '',
    settingChoice: null,
    pins: {},
    pinEditor: null,
    memories: [],
    remembering: null,
    alongside: {},
    selection: null,
    quick: false,
    quickChat: null,
    quickShot: null,
    quickQuestion: '',
    quickModel: null,
    deletedChat: null,
    findOpen: false,
    foundMessageId: null,
    selectedMessageId: null,
    openFolds: {},
    editRequested: null,
    changesRequest: null,
    modeChip: null,
    asides: {},
    addingKey: false,
    requests: [],
    inspectedRequestId: null,
    inspectedRequest: null,
    unrecordedReply: false,
    drafts: {},
    queued: {},
    steering: {},
    searchSuggestions: {},

    async init() {
      api.onEvent(handleEvent)
      api.window.ready()
      const [settings, picks, home, chatFilter, macAccent] = await Promise.all([
        api.settings.get(),
        api.commands.picks(),
        api.folders.home(),
        api.chats.filter(),
        api.settings.macAccent(),
        api.merges
          .list()
          .then((merges) => set({ merges }))
          .catch(() => {}),
        api.carryOns
          .list()
          .then((carryOns) => set({ carryOns }))
          .catch(() => {}),
        loadChats(),
        loadProviders(),
        loadPrompts(),
        loadPersonas(),
        loadProjects(),
        loadMemories(),
        loadMcpServers(),
      ])
      set({ settings, picks, home, chatFilter, macAccent, ready: true })
      // The window may have shown before everything loaded.
      if (!document.hidden) get().autoArchive()
      // A window left open (Go behind, or Stay on top) still tidies up. Hidden, the toast would go unseen.
      setInterval(() => {
        if (!document.hidden) get().autoArchive()
      }, AUTO_ARCHIVE_LOOK)
    },

    async openChat(chatId, how) {
      // Leaving a temporary chat ends it, unless it's being deleted already.
      const left = get().chats.find((c) => c.id === get().currentChatId && c.temporary)
      if (left && left.id !== chatId && get().deletedChat?.id !== left.id) leaveTemporary(left)
      set((s) => ({
        chatHistory: how === 'history' ? s.chatHistory : visit(s.chatHistory, s.currentChatId, chatId, how === 'step'),
        // ⌘N starts an ordinary chat; ⇧⌘N turns this on after.
        draftTemporary: false,
        currentChatId: chatId,
        view: 'chat',
        palette: null,
        systemPromptOpen: false,
        linkCodeOpen: false,
        selectedMessageId: null,
        findOpen: false,
        foundMessageId: null,
        // Picking a chat from the small window's chat list closes it.
        sidebarModal: false,
        recentChatIds: chatId ? touchRecent(s.recentChatIds, chatId) : s.recentChatIds,
      }))
      api.chats.viewing(chatId)
      forgetUnusedChats()
      if (chatId) await Promise.all([loadMessages(chatId), loadPins(chatId), loadLinkedFrom(chatId)])
      get().focusComposer()
    },

    cycleChats(step) {
      const s = get()
      const next = stepChatCycle(s.chatCycle, s.chats, s.recentChatIds, s.currentChatId, step)
      if (!next) return
      set({ chatCycle: next.cycle })
      void get().openChat(next.chatId, 'step')
    },

    autoArchive(now = false) {
      const s = get()
      const after = s.settings ? archiveChatsAfter(s.settings.archiveChats) : null
      // Not before the chats have loaded, which would count as today's run with nothing to go.
      if (!s.ready || after === null || (!now && Date.now() - s.autoArchivedAt < autoArchiveEvery(after))) return
      set({ autoArchivedAt: Date.now() })
      // The window still has something for these, which only it knows: drafts and the queue live here.
      const busy = new Set([
        ...(s.currentChatId ? [s.currentChatId] : []),
        ...Object.entries(s.drafts)
          .filter(([, d]) => d.text.trim() || d.attachments.length > 0)
          .map(([id]) => id),
        ...Object.keys(s.queued),
        ...Object.keys(s.statuses).filter((id) => isBusy(s.statuses[id])),
      ])
      const ids = chatsToArchive(s.chats, Date.now(), after, busy).map((c) => c.id)
      if (ids.length === 0) return
      reportErrors(api.chats.setArchived(ids, true))
      toast(archivedMessage(ids.length, after / (24 * 60 * 60 * 1000)), {
        action: { label: 'Undo', onClick: () => reportErrors(api.chats.setArchived(ids, false)) },
      })
    },

    goThroughHistory(step) {
      const s = get()
      const next = stepHistory(s.chatHistory, step, (id) => s.chats.some((c) => c.id === id))
      if (!next) return
      set({ chatHistory: next.history })
      void get().openChat(next.chatId, 'history')
    },

    endChatCycle() {
      const { chatCycle, currentChatId } = get()
      if (chatCycle) set({ chatCycle: null, recentChatIds: finishChatCycle(chatCycle, currentChatId) })
    },

    showMessage(messageId) {
      set({ view: 'chat', selectedMessageId: messageId })
    },

    jumpToLatest() {
      set((s) => ({ jumpedToLatest: s.jumpedToLatest + 1 }))
    },

    selectMessage(step) {
      const s = get()
      const next = stepSelection(currentMessages(s), s.selectedMessageId, step)
      if (next) set({ selectedMessageId: next })
      else get().clearSelectedMessage(true)
    },

    openFind() {
      // Already open: select what's in it, ready to type over. New: it focuses itself.
      if (get().findOpen) findInput?.select()
      else set({ findOpen: true, view: 'chat' })
    },

    closeFind() {
      set({ findOpen: false, foundMessageId: null })
      get().focusComposer()
    },

    setFoundMessage: (messageId) => set({ foundMessageId: messageId }),
    setFoldOpen: (key, open) => set((s) => ({ openFolds: setFold(s.openFolds, key, open) })),

    clearSelectedMessage(focus) {
      set({ selectedMessageId: null })
      if (focus) get().focusComposer()
    },

    setView: (view) => set({ view }),
    // Settings opens without the add-key form; only "Add API key…" opens it straight away.
    // Adding a key is on Providers; otherwise Settings opens on the page it was last on (12.20).
    openSettings: (addingKey = false) =>
      set({
        view: 'settings',
        palette: null,
        addingKey,
        settingsQuery: '',
        ...(addingKey ? { settingsPage: 'providers' as const } : {}),
      }),
    setSettingsPage: (settingsPage) => set({ settingsPage, settingsQuery: '' }),
    setSettingsQuery: (settingsQuery) => set({ settingsQuery }),
    editPrompt: (promptId) =>
      set(
        promptId
          ? { view: 'settings', palette: null, promptToEdit: promptId, settingsPage: 'chat', settingsQuery: '' }
          : { promptToEdit: null },
      ),
    editProject: (projectId) =>
      set(
        projectId
          ? { view: 'settings', palette: null, projectToEdit: projectId, settingsPage: 'projects', settingsQuery: '' }
          : { projectToEdit: null },
      ),
    showSetting: (label) =>
      set(
        label
          ? {
              view: 'settings',
              palette: null,
              settingToShow: label,
              settingsPage: pageToShow(label),
              settingsQuery: '',
            }
          : { settingToShow: null },
      ),
    chooseSetting: (settingChoice) => set({ settingChoice, palette: { page: 'setting' } }),
    askWith: (askModel, query) => set({ askModel, palette: { page: 'ask', ...(query ? { query } : {}) } }),
    setChatFilter(chatFilter) {
      set({ chatFilter })
      reportErrors(api.chats.setFilter(chatFilter))
    },
    async newChatInProject(projectId) {
      const project = get().projects.find((p) => p.id === projectId)
      if (!project) return
      await get().openChat(null)
      set({ draftFolder: project.folder })
      draftInProject(project)
    },
    async newChatInFolder(folder) {
      await get().openChat(null)
      if (get().currentChatId) return
      set({ ...settledDraft(), draftPreviousModel: null })
      await get().setFolder(folder)
    },
    setAddingKey: (addingKey) => set(addingKey ? { addingKey, settingsQuery: '' } : { addingKey }),
    openUsage: () => set({ view: 'usage', palette: null }),
    openToolLog: (focus) =>
      set(focus ? { view: 'tool-log', palette: null, toolLogFocus: focus } : { toolLogFocus: null }),
    openInspector: (messageId) => {
      set({
        view: 'inspector',
        palette: null,
        inspectedRequestId: null,
        inspectedRequest: null,
        unrecordedReply: false,
      })
      void api.inspector.list().then((requests) => {
        const id = openingRequest(requests, messageId)
        set({ requests, inspectedRequestId: id, unrecordedReply: !!messageId && !id })
        return loadInspected()
      })
    },
    inspectRequest: (inspectedRequestId) => {
      set({ inspectedRequestId, unrecordedReply: false })
      void loadInspected()
    },
    forgetRequests: () =>
      set({ requests: [], inspectedRequestId: null, inspectedRequest: null, unrecordedReply: false }),
    // The small window has no room for the sidebar, so ⌘\ opens the list as a modal there.
    toggleSidebar: () =>
      set((s) => (s.expanded ? { sidebarHidden: !s.sidebarHidden } : { sidebarModal: !s.sidebarModal, view: 'chat' })),
    searchChats: () => set({ sidebarHidden: false, view: 'chat', chatSearchWanted: true }),
    openPalette: (page = null, query, messageId) =>
      set({
        palette: { page, ...(query ? { query } : {}), ...(messageId ? { messageId } : {}) },
        // Snooze acts on the chat on screen, unless snoozeWith opened it for others.
        snoozing: null,
      }),
    closePalette: () => set({ palette: null }),
    togglePalette: () => set((s) => ({ palette: s.palette ? null : { page: null } })),
    dismissClipboardOffer: () => set({ clipboardOffer: null }),
    setCameFrom: (cameFrom) => set({ cameFrom }),
    setSpeakingId: (speakingId) => set({ speakingId }),
    expectSpokenReply: (chatId) => set({ awaitingSpoken: { chatId, at: Date.now() } }),
    dismissWarning: (chatId, level) => set((s) => ({ dismissedWarnings: { ...s.dismissedWarnings, [chatId]: level } })),
    focusComposer: () => composerInput?.focus(),
    setWelcome: (welcome) => set(welcome ? { welcome, view: 'chat', palette: null } : { welcome }),

    warmUp(typing = false) {
      if (typing && Date.now() - lastWarmUp < 10_000) return
      lastWarmUp = Date.now()
      const s = get()
      const model = s.quick ? (quickModelFor(s, s.quickModel, !!s.quickShot).model ?? s.defaultModel) : currentModel(s)
      if (model) api.providers.warm(model).catch(() => {})
    },
    setEditRequested: (editRequested) => set({ editRequested }),
    requestChanges: (request) =>
      set(
        request
          ? { view: 'chat', selectedMessageId: request.messageId, changesRequest: request }
          : { changesRequest: null },
      ),
    askAside: async (chatId, question) => {
      // Its ID is the window's, so its events are known from the first, whatever came before.
      const id = crypto.randomUUID()
      asking.set(chatId, id)
      try {
        await api.messages.askAside(chatId, id, question)
      } catch (error) {
        // Not started: no card, and the one before it was stopped.
        if (asking.get(chatId) === id) get().closeAside(chatId)
        throw error
      }
    },
    closeAside: (chatId) => {
      const id = asking.get(chatId) ?? get().asides[chatId]?.id
      asking.delete(chatId)
      set((s) => ({ asides: withoutKey(s.asides, chatId) }))
      if (id) api.messages.stopAside(chatId, id).catch(() => {})
    },
    setModeChip: (shown) => {
      const now = get().modeChip
      if (shown?.plain !== now?.plain || shown?.mode !== now?.mode) set({ modeChip: shown })
    },
    addPick: (key) => void api.commands.picked(key).then((picks) => set({ picks })),

    setModel: (model) => setModelOf(get().currentChatId, model),
    async setFolder(folder) {
      const chatId = get().currentChatId
      if (chatId) await api.chats.setFolder(chatId, folder)
      else set({ draftFolder: folder })
      // Linking is using it: one you forgot in Link folder… is back in Recent, a new chat's too,
      // which isn't saved till its first message (Liam's list).
      if (folder) await api.folders.forget(folder, false)
      // A folder an agent works in becomes a project here (8.6); a new chat takes its project's defaults.
      const project = folder ? await api.projects.linked(folder) : null
      if (project && !chatId && !get().currentChatId) draftInProject(project)
    },
    setPersona: (personaId) => setPersonaOf(get().currentChatId, personaId),
    async forkFrom(message) {
      const fork = await api.chats.fork(message.chatId, message.id)
      await get().openChat(fork.id)
      toast(`Forked into “${fork.title}”. The old chat is as it was.`)
    },
    async moveToNewChat() {
      const chatId = get().currentChatId
      if (!chatId) return
      const moving = api.chats.moveToNewChat(chatId)
      toast.promise(moving, {
        loading: 'Summarising the chat for a new one…',
        success: 'Moved to a new chat that starts from a summary. The old one is under Done.',
        error: (error: Error) => error.message,
      })
      const moved = await moving
      await get().openChat(moved.id)
    },
    async pinMessage(message) {
      const name = pinName(message)
      await api.pins.add(message.chatId, { name, text: messageText(message), messageId: message.id })
      toast(`Pinned “${name}”. It goes with every message in this chat.`)
    },
    async unpin(pin) {
      await api.pins.delete(pin.id)
      const { chatId, name, text, messageId } = pin
      toast(`Unpinned “${name}”.`, {
        action: { label: 'Undo', onClick: () => reportErrors(api.pins.add(chatId, { name, text, messageId })) },
      })
    },
    setPinEditor: (pinEditor) => set({ pinEditor, palette: null }),
    setAlongside(model) {
      const key = get().currentChatId ?? ''
      set((s) => {
        const alongside = { ...s.alongside }
        if (model) alongside[key] = model
        else delete alongside[key]
        return { alongside }
      })
    },
    setRemembering: (text) => set({ remembering: text === null ? null : { text }, palette: null }),
    async setUsesMemory(usesMemory) {
      const chatId = get().currentChatId
      if (chatId) await api.chats.setUsesMemory(chatId, usesMemory)
    },
    async setWebSearch(webSearch) {
      const chatId = get().currentChatId
      if (chatId) await api.chats.setWebSearch(chatId, webSearch)
      else set({ draftWebSearch: webSearch })
    },
    async setTool(group, on) {
      const chatId = get().currentChatId
      if (chatId) return api.chats.setTool(chatId, group, on)
      if (group === 'search') return set({ draftWebSearch: on })
      const rest = Object.fromEntries(Object.entries(get().draftTools).filter(([g]) => g !== group))
      set({ draftTools: on === null ? rest : { ...rest, [group]: on } })
    },
    async setMcpOff(serverId, off) {
      const chatId = get().currentChatId
      if (chatId) await api.chats.setMcpOff(chatId, serverId, off)
      else {
        const rest = get().draftMcpOff.filter((id) => id !== serverId)
        set({ draftMcpOff: off ? [...rest, serverId] : rest })
      }
    },
    async setWorksInFolder(worksInFolder) {
      const chatId = get().currentChatId
      if (chatId) await api.chats.setWorksInFolder(chatId, worksInFolder)
      else set({ draftWorksInFolder: worksInFolder })
    },
    async setHarnessMode(mode) {
      const chatId = get().currentChatId
      if (chatId) await api.chats.setHarnessMode(chatId, mode)
      else set({ draftHarnessMode: mode })
    },
    async setReasoning(reasoning) {
      const chatId = get().currentChatId
      if (chatId) await api.chats.setReasoning(chatId, reasoning)
      else set({ draftReasoning: reasoning })
    },

    setSystemPrompt: (systemPrompt) => setSystemPromptOf(get().currentChatId, systemPrompt),

    setQuickQuestion: (quickQuestion) => set({ quickQuestion }),
    setQuickModel: (quickModel) => set({ quickModel }),

    async askQuick(asked, mask = false) {
      const { text: question, masks } = mask ? maskForNewChat(asked) : { text: asked, masks: null }
      rememberFrom(question)
      const quickShot = get().quickShot
      // The answer shows at once, so a second ↩ can't ask again while the shot is being shrunk.
      let quickChat: NonNullable<State['quickChat']> = { chatId: null, asked: question.trim(), replaces: false }
      set({ quickChat })
      const image = quickShot ? await quickShot.shrunk : undefined
      if (image) {
        // Its thumbnail is the shrunk shot, the one the model gets. Unless you've moved on meanwhile.
        const url = await dataUrl(image).catch(() => null)
        if (get().quickChat !== quickChat) return
        if (url) {
          quickChat = { ...quickChat, shot: { image, url } }
          set({ quickChat })
        }
      }
      const start = quickStart(get(), get().quickModel, !!image)
      const ask = async (): Promise<string> => {
        const chatId = await api.quick.ask(question, start, image ? [image] : [])
        if (masks) keepMasks(chatId, masks)
        return chatId
      }
      // The shot and the question are kept until the chat has started, so a failed ask goes back to them.
      if (await startQuick(quickChat, ask)) {
        if (get().quickShot === quickShot) setQuickShot(null)
        set({ quickQuestion: '' })
      }
    },

    async openQuickShot(question) {
      const quickShot = get().quickShot
      if (!quickShot) return
      const input = await quickShot.shrunk
      // Unless you've left the view, or taken another, meanwhile.
      if (get().quickShot !== quickShot) return
      // Not setQuickShot: the draft takes over its thumbnail.
      set({ quickShot: null, quickQuestion: '' })
      await get().openChat(null)
      // After anything already in the new chat's composer.
      const shot = { ...quickShot.shot, input }
      get().updateDraft(null, (draft) => joinDrafts(draft, { text: question.trim(), attachments: [shot] }))
      api.window.leaveQuick()
      get().focusComposer()
    },

    async actOnSelection(choice, mask = false) {
      const selection = get().selection
      if (!selection) return
      const translateTo = get().settings?.translateTo ?? 'English'
      const action = choice.kind === 'action' ? SELECTION_ACTIONS.find((a) => a.id === choice.action) : undefined
      const prompt = choice.kind === 'prompt' ? get().prompts.find((p) => p.id === choice.promptId) : undefined
      const asked = action?.title({ translateTo }) ?? prompt?.name ?? ''
      // A saved prompt might be either kind, so it gets the choice to replace; you can ignore it.
      const replaces = action?.replaces ?? true
      const quickChat = { chatId: null, asked, replaces }
      set({ quickChat })
      const start = quickStart(get(), get().quickModel)
      const { text, masks } = mask ? maskForNewChat(selection.text) : { text: selection.text, masks: null }
      const chatId = await startQuick(quickChat, async () => {
        const id = await api.quick.act(text, choice, start)
        if (masks) keepMasks(id, masks)
        return id
      })
      // Unless you've selected something else since.
      if (chatId && get().selection === selection) set({ selection: { ...selection, chatId, replaces } })
    },

    async runPrompt(prompt) {
      const chatId = get().currentChatId
      // Run from an app, an empty chat opened from it later suggests it (10.6).
      const app = get().cameFromApp
      if (app) get().addPick(pickKey.fromApp(app.bundleId, prompt.id))
      const files = await applyPrompt(chatId, prompt)
      let clipboard = ''
      if (placeholdersIn(prompt.text).has('clipboard')) {
        const text = await api.clipboard.text()
        if (text === null) toast('Your clipboard holds a password, so {{clipboard}} was left empty.')
        clipboard = text ?? ''
        // A `$skill` it names stays text, as a pasted one does; the prompt's own are loaded.
        markPastedSkills(chatId, clipboard)
      }
      // What's in the composer goes where {{selection}} is, as ⌃⌥A's selection would.
      let caret: number | null = null
      get().updateDraft(chatId, (draft) => {
        const filled = fillInComposer(prompt.text, draft.text, { clipboard, date: today() })
        caret = filled.caret
        // A prompt with a reply shape gives the message its shape; one without keeps any it had.
        const format = replyFormat(prompt) ?? draft.format ?? null
        return {
          text: filled.text,
          attachments: [...files.map(draftAttachment), ...draft.attachments],
          ...(format ? { format } : {}),
        }
      })
      // Unless you've gone to another chat while its files loaded: its draft has the prompt, not this one.
      if (get().currentChatId !== chatId) return
      get().focusComposer()
      requestAnimationFrame(() => {
        const at = caret ?? composerInput?.value.length ?? 0
        composerInput?.setSelectionRange(at, at)
      })
    },

    showWhatsNew(whatsNew) {
      set({ whatsNew })
      if (!whatsNew) get().focusComposer()
    },

    showAttachmentText(attachmentText) {
      set({ attachmentText })
      if (!attachmentText) get().focusComposer()
    },

    setImporting: (importing) => set({ importing }),
    setRestoring: (restoring) => set({ restoring }),
    setChatSelection: (chatSelection) => set({ chatSelection }),

    archiveChats(chats, archived) {
      const ids = chats.filter((c) => !!c.archivedAt !== archived).map((c) => c.id)
      set({ chatSelection: NO_SELECTION })
      if (ids.length === 0) return
      reportErrors(api.chats.setArchived(ids, archived))
      if (archived && ids.includes(get().currentChatId ?? '')) void get().openChat(null)
      toast(`Marked ${countOf(ids.length, 'chat')} ${archived ? 'done' : 'not done'}.`, {
        action: { label: 'Undo', onClick: () => reportErrors(api.chats.setArchived(ids, !archived)) },
      })
    },

    snoozeChats(chats, until) {
      const changing = chats.filter((c) => !c.temporary && (until !== null || c.snoozedUntil !== null))
      set({ chatSelection: NO_SELECTION })
      if (changing.length === 0) return
      const ids = changing.map((c) => c.id)
      // A time that's gone (a choice left open past it) is said now, before the chat leaves.
      if (until !== null && until <= Date.now()) {
        toast.error('That time has gone. Pick another.')
        return
      }
      const what = changing.length === 1 ? `“${changing[0]!.title}”` : countOf(changing.length, 'chat')
      // Undo puts each back: done, snoozed till its old time, or where it was in the list.
      const undo = (): void => {
        for (const c of changing) {
          // Done when it was, so it keeps its place in Done and its tidy-up's wait.
          if (c.archivedAt) {
            reportErrors(api.chats.setArchived([c.id], true, c.archivedAt))
            continue
          }
          if (c.snoozedUntil === null) reportErrors(api.chats.snooze([c.id], null, false))
          else if (c.snoozedUntil > Date.now()) reportErrors(api.chats.snooze([c.id], c.snoozedUntil))
          // Its old time passed meanwhile: it comes back, as that snooze would have brought it.
          else reportErrors(api.chats.snooze([c.id], null))
        }
      }
      // Said once it's done, so a refusal isn't followed by "Snoozed".
      api.chats.snooze(ids, until).then(
        () => {
          if (until !== null && ids.includes(get().currentChatId ?? '')) void get().openChat(null)
          toast(until === null ? `Unsnoozed ${what}.` : `Snoozed ${what} until ${snoozeLabel(until)}.`, {
            action: { label: 'Undo', onClick: undo },
          })
        },
        (error: Error) => toast.error(error.message),
      )
    },

    snoozeWith(chats) {
      set({ snoozing: chats.map((c) => c.id), palette: { page: 'snooze' } })
    },

    bookmarkChats(chats, on) {
      set({ chatSelection: NO_SELECTION })
      // Done chats can't be bookmarked, as from a row's menu.
      const changing = chats.filter((c) => (c.pinned !== null) !== on && (!on || !c.archivedAt))
      if (changing.length === 0) return
      const order = bookmarkedChats(get().chats).map((c) => c.id)
      // One at a time, so they're bookmarked in the order shown. (A bookmarked chat is `pinned` in
      // the API and the database, as it was before bookmarks took the Pinned section's place.)
      const each = async (add: boolean): Promise<void> => {
        for (const c of changing) await (add ? api.chats.pin(c.id) : api.chats.unpin(c.id))
      }
      reportErrors(each(on))
      const count = countOf(changing.length, 'chat')
      toast(on ? `Bookmarked ${count}.${bookmarksHint()}` : `Removed the bookmarks from ${count}.`, {
        action: {
          label: 'Undo',
          onClick: () => reportErrors(on ? each(false) : each(true).then(() => api.chats.orderPinned(order))),
        },
      })
    },

    deleteChats(chats) {
      set({ chatSelection: NO_SELECTION })
      if (chats.length === 0) return
      // As deleteChat: what's queued goes back to each chat's draft, so Undo brings it back too.
      for (const chat of chats) {
        const queued = takeQueued(chat.id)
        if (queued) handBack(chat.id, queued)
      }
      const wasOpen = chats.find((c) => c.id === get().currentChatId) ?? null
      reportErrors(Promise.all(chats.map((c) => api.chats.delete(c.id))))
      // Delete all chats is in Settings, which stays open.
      const { view } = get()
      if (wasOpen)
        void get()
          .openChat(null)
          .then(() => view !== 'chat' && set({ view }))
      toast(`Deleted ${countOf(chats.length, 'chat')}.`, {
        action: {
          label: 'Undo',
          onClick: () =>
            reportErrors(
              Promise.all(chats.map((c) => api.chats.restore(c.id))).then(async () => {
                if (wasOpen) await get().openChat(wasOpen.id)
              }),
            ),
        },
      })
    },
    nameSpeakers(namingSpeakers) {
      set({ namingSpeakers })
      if (!namingSpeakers) get().focusComposer()
    },

    setFolderPicker(picker) {
      set(picker ? { folderPicker: picker, palette: null } : { folderPicker: null })
      if (!picker) get().focusComposer()
    },

    setLinkCodeOpen(open) {
      set(open ? { linkCodeOpen: true, palette: null } : { linkCodeOpen: false })
    },
    setSystemPromptOpen(open) {
      set(open ? { systemPromptOpen: true, palette: null } : { systemPromptOpen: false })
      if (!open) get().focusComposer()
    },

    setRecoveryCodeOpen(open) {
      set(open ? { recoveryCodeOpen: open, palette: null } : { recoveryCodeOpen: false })
    },

    async setProvider(providerId) {
      const { providers, chats, settings } = get()
      const models = providers.find((p) => p.id === providerId && p.connected)?.models ?? []
      // Newest first; not workers', whose cheap model you didn't pick.
      const recent = chats.filter((c) => !isWorker(c)).map((c) => c.model)
      const model = pickModelForProvider(models, recent, settings?.defaultModel ?? null)
      if (model) await get().setModel(model)
    },

    async send(text, attachments, to = get().currentChatId, format = null) {
      let chatId = to
      if (!chatId) {
        // A new chat is only saved once you send something.
        const chat = await api.chats.create({
          ...newChatStart(get()),
          temporary: get().draftTemporary,
          previousModel: get().draftPreviousModel,
          folder: get().draftFolder,
          webSearch: get().draftWebSearch,
          tools: get().draftTools,
          mcpOff: get().draftMcpOff,
          worksInFolder: get().draftWorksInFolder,
          harnessMode: get().draftHarnessMode,
        })
        chatId = chat.id
        moveMasks(null, chat.id)
        set((s) => ({
          // A second model picked for the new chat stays with it.
          alongside: moveKey(s.alongside, '', chat.id),
          currentChatId: chat.id,
          chatHistory: chatCreated(s.chatHistory, chat.id),
          draftModel: null,
          draftPreviousModel: null,
          draftFolder: null,
          draftWebSearch: null,
          draftTools: {},
          draftMcpOff: [],
          draftWorksInFolder: true,
          draftHarnessMode: null,
          draftSystemPrompt: null,
          draftReasoning: null,
          draftPersonaId: undefined,
          draftTemporary: false,
          messages: { ...s.messages, [chat.id]: [] },
          recentChatIds: touchRecent(s.recentChatIds, chat.id),
        }))
        api.chats.viewing(chat.id)
      }
      rememberFrom(text)
      await api.messages.send(chatId, text, attachments, get().alongside[chatId], format)
    },

    updateDraft(chatId, change) {
      const key = chatId ?? ''
      set((s) => ({ drafts: { ...s.drafts, [key]: change(s.drafts[key] ?? EMPTY_DRAFT) } }))
    },

    forgetSelection: () => set({ selection: null }),

    queueMessage(chatId, draft) {
      set((s) => {
        const before = s.queued[chatId]
        return {
          queued: {
            ...s.queued,
            [chatId]: { ...joinDrafts(before ?? EMPTY_DRAFT, draft), at: before?.at ?? Date.now() },
          },
        }
      })
      // The reply may have finished as you pressed Enter.
      if (!isBusy(get().statuses[chatId])) releaseQueued(chatId)
    },

    unqueueMessage(chatId) {
      const queued = takeQueued(chatId)
      if (queued) handBack(chatId, queued)
      get().focusComposer()
    },

    async steer(chatId, text) {
      // The chip shows first: the loop can read it (steer-taken) before the call comes back.
      const before = get().steering[chatId]
      set((s) => ({
        steering: { ...s.steering, [chatId]: [s.steering[chatId], text].filter(Boolean).join('\n\n') },
      }))
      if (await api.messages.steer(chatId, text)) return true
      set((s) => ({ steering: before ? { ...s.steering, [chatId]: before } : withoutKey(s.steering, chatId) }))
      return false
    },

    archive(chat) {
      reportErrors(api.chats.archive(chat.id))
      if (chat.id === get().currentChatId) void get().openChat(null)
      toast(`Marked “${chat.title}” done.`, {
        action: { label: 'Undo', onClick: () => reportErrors(api.chats.unarchive(chat.id)) },
      })
    },

    unarchive(chat) {
      reportErrors(api.chats.unarchive(chat.id))
      toast(`Marked “${chat.title}” not done.`, {
        action: { label: 'Undo', onClick: () => reportErrors(api.chats.archive(chat.id)) },
      })
    },

    bookmarkChat(chat) {
      reportErrors(api.chats.pin(chat.id))
      toast(`Bookmarked “${chat.title}”.${bookmarksHint()}`, {
        action: { label: 'Undo', onClick: () => reportErrors(api.chats.unpin(chat.id)) },
      })
    },

    unbookmarkChat(chat) {
      const order = bookmarkedChats(get().chats).map((c) => c.id)
      reportErrors(api.chats.unpin(chat.id))
      toast(`Removed the bookmark from “${chat.title}”.`, {
        action: {
          label: 'Undo',
          onClick: () => reportErrors(api.chats.pin(chat.id).then(() => api.chats.orderPinned(order))),
        },
      })
    },

    renameTag(from, to) {
      const filter = get().chatFilter
      reportErrors(
        api.chats.renameTag(from, to).then(() => {
          if (filter?.kind === 'tag' && sameTag(filter.name, from)) get().setChatFilter({ kind: 'tag', name: to })
        }),
      )
    },

    deleteTag(tag) {
      const filter = get().chatFilter
      api.chats.deleteTag(tag).then((ids) => {
        if (filter?.kind === 'tag' && sameTag(filter.name, tag)) get().setChatFilter(null)
        toast(`Deleted the tag “${tag}” from ${ids.length} ${ids.length === 1 ? 'chat' : 'chats'}.`, {
          action: { label: 'Undo', onClick: () => reportErrors(api.chats.tag(ids, tag)) },
        })
      }, reportErrors)
    },

    deleteChat(chat) {
      // Deleting stops the reply, which would send what's queued behind it into the deleted chat.
      // It goes back to the chat's draft instead, so Undo brings it back too.
      const queued = takeQueued(chat.id)
      if (queued) handBack(chat.id, queued)
      reportErrors(api.chats.delete(chat.id))
      set({ deletedChat: chat })
      const wasOpen = chat.id === get().currentChatId
      if (wasOpen) void get().openChat(null)
      toast(`Deleted “${chat.title}”.`, {
        // Undo puts you back where you were.
        action: { label: 'Undo', onClick: () => reportErrors(get().restoreChat(chat, wasOpen)) },
      })
    },

    newTemporaryChat({ leave = true } = {}) {
      const s = get()
      // A second ⇧⌘N takes you back out (Liam), keeping what you've typed in a new one.
      if (!s.currentChatId && s.draftTemporary) return leave ? set({ draftTemporary: false }) : undefined
      const leaving = leave && !!currentChat(s)?.temporary
      void get().openChat(null)
      if (!leaving) set({ draftTemporary: true })
    },

    setDraftTemporary: (draftTemporary) => set({ draftTemporary }),

    async keepChat(chat) {
      await api.chats.keep(chat.id)
      // At once, not when the list reloads: leaving it meanwhile mustn't delete it as temporary.
      set((s) => ({ chats: s.chats.map((c) => (c.id === chat.id ? { ...c, temporary: false } : c)) }))
      toast(`Kept “${chat.title}”. It’s in your chats now.`)
    },

    async restoreChat(chat, open) {
      if (get().deletedChat?.id === chat.id) set({ deletedChat: null })
      await api.chats.restore(chat.id)
      if (open) await get().openChat(chat.id)
    },
  }
})

/** What a chat is doing (shared/chat-status.ts), or null. */
export const useChatStatus = (chatId: string | null | undefined): ChatStatus | null =>
  useStore((s) => (chatId ? s.statuses[chatId] : undefined) ?? null)

/** Whether a reply or a summary is running in the chat, so sending, editing and Compact wait. */
export const useBusy = (chatId: string | null | undefined): boolean =>
  useStore((s) => isBusy(chatId ? s.statuses[chatId] : null))

/**
 * The compact answer view shows its answer, and that answer's chat is the open one, so the chat
 * commands (copy, paste, stop) act on it. Until then they'd act on the chat behind the view.
 */
export const showsQuickAnswer = (s: StoreState): boolean =>
  !!s.quickChat?.chatId && s.quickChat.chatId === s.currentChatId

// The selectors themselves are in shared/command-context.ts, so the command context uses the same ones.
export const useCurrentChat = (): Chat | null => useStore(currentChat)
export const useCurrentModel = (): ModelRef | null => useStore(currentModel)
export const useCurrentProvider = (): ProviderInfo | null => useStore(currentProvider)
export const useCurrentProviderName = (): string | null => useStore(currentProviderName)
export const useCurrentModelInfo = (): ModelInfo | null => useStore(currentModelInfo)
export const useCurrentReasoning = (): ReasoningLevel => useStore(currentReasoning)
export const useCurrentPersona = (): Persona | null => useStore(currentPersona)
export const useCurrentMessages = (): Message[] => useStore(currentMessages)
/**
 * Whether a connected model could describe an image for one that can't see (12.10): main asks the
 * same pickDescriber, so Describe only shows when it would work.
 */
export const useCanDescribe = (): boolean =>
  useStore(
    (s) =>
      pickDescriber(
        s.providers.flatMap((p) => (p.connected ? p.models : [])),
        [s.settings?.defaultModel ?? null, currentModel(s)],
      ) !== null,
  )
/** Whether requests are being recorded. Main decides the default (shared/settings.ts, resolveSettings). */
export const useRecording = (): boolean => useStore((s) => !!s.settings?.recordRequests)

/** Whether a fold (`foldKey`) is open, and a way to open or close it, kept as the message list redraws it. */
export function useFold(key: string): [boolean, (open: boolean) => void] {
  const open = useStore((s) => key in s.openFolds)
  const setFoldOpen = useStore((s) => s.setFoldOpen)
  return [open, (next) => setFoldOpen(key, next)]
}

/** "1 chat", "3 chats". */
const countOf = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`

/**
 * The side question (/btw) each chat's card shows, by its ID. A chat missing has no card, so its
 * answer's events are dropped.
 */
const asking = new Map<string, string>()

/** `record` without `key`. */
const withoutKey = <T>(record: Record<string, T>, key: string): Record<string, T> =>
  Object.fromEntries(Object.entries(record).filter(([k]) => k !== key))

export const useDraft = (chatId: string | null): Draft => useStore((s) => s.drafts[chatId ?? ''] ?? EMPTY_DRAFT)
export const useQueued = (chatId: string | null): QueuedMessage | null =>
  useStore((s) => (chatId ? s.queued[chatId] : undefined) ?? null)

export const hasAnyProvider = (providers: ProviderInfo[]): boolean => providers.some((p) => p.connected)

/** An image as a `data:` address, which needs no revoking. */
async function dataUrl(image: AttachmentInput): Promise<string> {
  const reader = new FileReader()
  const read = new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('The screenshot couldn’t be read.'))
  })
  reader.readAsDataURL(new Blob([new Uint8Array(image.data)], { type: image.mediaType }))
  return read
}

// Lets development tools poke at state (e.g. to preview the UI with sample chats).
if (import.meta.env.DEV) Object.assign(window, { __store: useStore })

/** Reads a reply aloud (10.4), or stops it if it's the one being read; its button says which. */
export function readAloud(id: string, markdown: string): void {
  const { speakingId, setSpeakingId } = useStore.getState()
  if (speakingId === id) return stopSpeaking()
  setSpeakingId(id)
  const { settings, currentChatId } = useStore.getState()
  speak(
    id,
    markdown,
    () => {
      if (useStore.getState().speakingId === id) setSpeakingId(null)
    },
    {
      reader: settings?.reader ?? 'mac',
      macVoice: settings?.macVoice ?? null,
      speed: settings?.readSpeed ?? 1,
      ...(currentChatId && { chatId: currentChatId }),
    },
  )
}

/**
 * Follows a pockagent:// link (10.5): fills in a new chat (with its model, persona and folder) or the
 * quick box, or opens a chat. Never sends: anything can open a link. A folder must be one you've
 * linked before or a project's, so a page can't point a chat at one you never chose.
 */
async function followDeepLink(link: DeepLink): Promise<void> {
  const state = useStore.getState()
  if (link.kind === 'quick') return state.setQuickQuestion(link.text)
  if (link.kind === 'chat') {
    if (!state.chats.some((c) => c.id === link.id && !c.deletedAt)) return void toast('That chat isn’t there any more.')
    return state.openChat(link.id)
  }
  await state.openChat(null)
  const { personas, models } = useStore.getState()
  if (link.persona) {
    const persona = personas.find((p) => p.name.toLowerCase() === link.persona!.toLowerCase())
    if (persona) state.setPersona(persona.id)
    else toast(`There’s no persona called “${link.persona}”.`)
  }
  if (link.model) {
    const model = models.find((m) => m.providerId === link.model!.providerId && m.modelId === link.model!.modelId)
    if (model) state.setModel({ providerId: model.providerId, modelId: model.modelId })
    else toast(`The link asked for ${link.model.providerId}/${link.model.modelId}, which isn’t connected.`)
  }
  if (link.folder) {
    const known = [...(await api.folders.recent(link.folder)), ...useStore.getState().projects.map((p) => p.folder)]
    if (known.includes(link.folder)) await state.setFolder(link.folder)
    else toast('A link can only open a folder you’ve linked before.', { description: link.folder })
  }
  state.updateDraft(null, (draft) => ({ ...draft, text: link.text }))
  state.focusComposer()
}
