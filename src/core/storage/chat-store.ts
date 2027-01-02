import type { ToolChoices } from '@shared/model-tools'
import type {
  ImportSummary,
  Bookmark,
  BookmarkTarget,
  ClipboardEntry,
  AttachmentInput,
  DeletedVersion,
  AttachmentKind,
  Chat,
  ChatSettings,
  DocumentInfo,
  ErrorAction,
  FinishReason,
  HarnessSession,
  Message,
  MessagePart,
  MessageRole,
  MessageStatus,
  ModelRef,
  Memory,
  Persona,
  PdfInfo,
  PersonaPatch,
  Pin,
  PinPatch,
  Project,
  ProjectPatch,
  ReasoningLevel,
  ReplyFormat,
  ReplyReasoning,
  SavedPrompt,
  SavedPromptPatch,
  SearchResult,
  TitleSource,
  TokenUsage,
  ToolRun,
  UsageEntry,
  HarnessMode,
  ChatWorktree,
} from '@shared/types'

/** An attachment to save. A PDF or Office file comes with what main read from it, and its `text`. */
export type NewAttachment = AttachmentInput & { text?: string }

export interface NewMessage {
  chatId: string
  role: MessageRole
  parts: MessagePart[]
  model?: ModelRef | null
  status?: MessageStatus
  attachments?: NewAttachment[]
  usage?: TokenUsage | null
  /** Put it just before this message instead of at the end. */
  before?: string
  /**
   * The message it follows. Left out, it's the end of the branch on screen. An edit gives its
   * original's parent, which starts a branch beside it.
   */
  parentId?: string | null
  /** Copy this message's attachments to it, as an edit keeps its original's. */
  attachmentsFrom?: string
  /** The folder it was written in (8.1). Left out, the chat's folder now. */
  folder?: string | null
  /** The shape its reply has to fit (structured output). */
  format?: ReplyFormat | null
}

export interface MessagePatch {
  parts?: MessagePart[]
  status?: MessageStatus
  error?: string | null
  errorAction?: ErrorAction | null
  usage?: TokenUsage | null
  finishReason?: FinishReason | null
  reasoning?: ReplyReasoning | null
  format?: ReplyFormat | null
}

/** Deleted chats, messages and saved prompts are kept this long (for a future sync to pass on), then removed for good. */
export const KEEP_DELETED_FOR = 30 * 24 * 60 * 60 * 1000
/**
 * While chats are only kept for a set time (7.3), what you delete is erased at the next purge
 * instead, once it's been deleted this long: long enough for Undo and "Reopen deleted chat".
 */
export const KEEP_DELETED_BRIEFLY_FOR = 60 * 60 * 1000

/** A new chat's settings. `temporary`: it's kept in memory, never saved (with-temporary-chats.ts). */
export type NewChatSettings = Omit<ChatSettings, 'model'> & {
  /** Its ID, when one was needed before it was made (a task's worktree is named for it). */
  id?: string
  temporary?: boolean
  previousModel?: ModelRef | null
  /** Its tags (11.2), from the chat it's a copy of. */
  tags?: string[]
  folder?: string | null
  /** Whether it searches the web (9.4), or null for the default. */
  webSearch?: boolean | null
  /** The MCP servers it doesn't use (9.6). */
  mcpOff?: string[]
  /** Tool groups on or off for it alone (12.22). */
  tools?: ToolChoices
  /** Claude Code works in its folder (9.12). On unless false. */
  worksInFolder?: boolean
  /** Its mode at work; null or missing for the default. */
  harnessMode?: HarnessMode | null
  /** Started as a background task (9.14). */
  task?: boolean
  /** The chat that started it (start_chat). */
  startedFrom?: string | null
  /** A worker (hand_off): the call in its parent's reply that started it. */
  handOff?: string | null
  /** Its own worktree, made before it (a task's copy), or `new` to make one. */
  worktree?: ChatWorktree | 'new' | null
}

/**
 * The tables Export everything writes (11.4): your chats and your setup, parents before what
 * points at them, so an import adds them in this order. Not the usage log, clipboard history or
 * settings.
 */
export const EXPORT_TABLES = [
  'chats',
  'messages',
  'attachments',
  'pins',
  'tool_runs',
  'prompts',
  'prompt_attachments',
  'personas',
  'projects',
  'memories',
] as const
export type ExportTable = (typeof EXPORT_TABLES)[number]

/** The two tables whose rows carry a file's bytes, which an export keeps as files of their own. */
export type BlobTable = 'attachments' | 'prompt_attachments'

/** Rows as SQLite has them, live ones only, without the bytes of files (`data`). */
export type ExportRows = Record<ExportTable, Record<string, unknown>[]>

/**
 * What importing an export would add (planImport): the rows that aren't here yet, the chats you
 * deleted here that it brings back, and the chats already here whose newest message changes, with
 * the one each had, for Undo.
 */
export interface ImportPlan {
  rows: ExportRows
  revive: string[]
  leaves: { chatId: string; leaf: string | null; was: string | null }[]
  summary: Omit<ImportSummary, 'file'>
}

/** What an import added, to take it back (Undo). */
export interface ImportUndo {
  ids: Record<ExportTable, string[]>
  /** The chats it brought back, with when they'd been deleted. */
  revived: { chatId: string; at: number }[]
  leaves: { chatId: string; was: string | null }[]
}

/** Every row of one chat, as SQLite has them, to move it between stores. */
export interface ChatRows {
  chats: Record<string, unknown>[]
  messages: Record<string, unknown>[]
  attachments: Record<string, unknown>[]
  pins: Record<string, unknown>[]
}

export interface ChatPatch {
  title?: string
  titleSource?: TitleSource
  model?: ModelRef
  systemPrompt?: string | null
  reasoning?: ReasoningLevel
  personaId?: string | null
  usesMemory?: boolean
  /** The folder it's linked to (8.1), or null to unlink it. */
  folder?: string | null
  /** The tools that run without asking in it (9.1). */
  allowedTools?: string[]
  /** Whether it searches the web (9.4), or null for the default in Settings. */
  webSearch?: boolean | null
  /** The MCP servers it doesn't use (9.6). */
  mcpOff?: string[]
  /** Tool groups on or off for it alone (12.22). */
  tools?: ToolChoices
  /** Claude Code works in its folder (9.12). */
  worksInFolder?: boolean
  /** Its mode at work; null for the default. */
  harnessMode?: HarnessMode | null
  /** Its own worktree: `new` to make one, null to work in the folder. */
  worktree?: ChatWorktree | 'new' | null
  /** The Claude Code session it works in (9.12), or null to start a new one. */
  harnessSession?: HarnessSession | null
}

/**
 * Where chats live. v1 is SQLite on this machine (`SqliteChatStore`); an account-backed
 * store can implement the same interface later. Methods are async so a network store fits.
 * Deletes are soft (they set `deletedAt`) so a sync service can pass them on, and purged later.
 */
export interface ChatStore {
  listChats(): Promise<Chat[]>
  /**
   * The tops of every chat's own worktree, made or removed, deleted chats' too until they're
   * purged (15.3): a worktree no chat has is one the purge left, to tidy.
   */
  worktreeTops(): Promise<string[]>
  /** How many chats listChats has that aren't temporary, without reading them. */
  countSavedChats(): Promise<number>
  getChat(id: string): Promise<Chat | null>
  /** Settings left out are none: your custom instructions, the model's default level, no persona. */
  createChat(model: ModelRef, settings?: NewChatSettings): Promise<Chat>
  updateChat(id: string, patch: ChatPatch): Promise<Chat>
  /**
   * Archived chats stay in listChats (with `archivedAt` set) and in search, so they can still be
   * opened. Chat lists leave them out themselves.
   */
  setArchived(id: string, archived: boolean): Promise<void>
  /**
   * setArchived for several chats at once (archiving by itself, 11.13), in one write. Unarchiving
   * notes when (`unarchivedAt`), so archiving by itself gives the chat a full period again.
   * Archiving notes `at` as when they were done, else now.
   */
  setArchivedMany(ids: string[], archived: boolean, at?: number): Promise<void>
  /**
   * Snoozes these chats until `until`, out of the list (and out of Done) until then; null brings
   * them back, noting when (`unsnoozed_at`), which puts them at the top of the list; or, without
   * `top` (Undo), where they were. Marking a snoozed chat done keeps its time hidden (Done wins),
   * so marking it not done again, or Undo, snoozes it again; one whose time passed meanwhile isn't.
   */
  setSnoozed(ids: string[], until: number | null, top?: boolean): Promise<void>
  /** The snoozed chats, not deleted or done ones, and when each comes back. */
  snoozedChats(): Promise<{ id: string; until: number }[]>
  /**
   * Pins a chat (11.1) after the other pinned chats, or unpins it. Pinning one that's pinned leaves
   * it where it is. An archived chat keeps its pin, for when it comes back.
   */
  setPinned(id: string, pinned: boolean): Promise<void>
  /**
   * Puts these pinned chats in this order, in the places they hold between them, so pinned chats
   * not given (archived, or outside the sidebar's filter) keep theirs. Chats not pinned are left alone.
   */
  orderPinned(ids: string[]): Promise<void>
  /**
   * Adds a tag to these chats (11.2), or takes it off with `on` false. Chats that have it already,
   * or don't, stay as they are.
   */
  tagChats(ids: string[], tag: string, on: boolean): Promise<void>
  /** Calls a tag something else on every chat with it, deleted ones too, merging into `to` if it's a tag already. */
  renameTag(from: string, to: string): Promise<void>
  /** Takes a tag off every chat, deleted ones too. Resolves to the chats it was on, for Undo. */
  deleteTag(tag: string): Promise<string[]>
  deleteChat(id: string): Promise<void>
  /** Undoes deleteChat: brings back the chat with the messages and attachments deleted along with it. */
  restoreChat(id: string): Promise<void>
  /** Saves a temporary chat for good, as it is, under the same ID. A saved chat stays as it is. */
  keepChat(id: string): Promise<void>

  /**
   * The branch on screen. With `compared`, for the screen only, a reply side by side with another
   * has that other one right after it (Message.comparedWith); a request never sees it.
   */
  listMessages(chatId: string, options?: { compared?: boolean }): Promise<Message[]>
  addMessage(input: NewMessage): Promise<Message>
  updateMessage(id: string, patch: MessagePatch): Promise<Message>
  /**
   * Removes `messageId` and everything after it on its branch; other branches stay. The branch on
   * screen then ends at its parent.
   */
  deleteMessagesFrom(chatId: string, messageId: string): Promise<void>
  /**
   * Deletes one version of a message and everything below it on its branch, and shows the version
   * before it (or after, for the first). Resolves to what Undo needs to put it back.
   */
  deleteVersion(chatId: string, messageId: string): Promise<DeletedVersion>
  /** Puts back a version deleteVersion removed, and shows it. */
  restoreVersion(chatId: string, deleted: DeletedVersion): Promise<void>
  /** `messageId` and the other versions of it (its branch siblings), oldest first. */
  siblingsOf(messageId: string): Promise<string[]>
  /** Shows the branch through `messageId`, down to its newest message. */
  showBranch(chatId: string, messageId: string): Promise<void>
  /** Two replies to one message, side by side, each naming the other until one is kept. */
  compare(a: string, b: string): Promise<void>
  /** Ends a side by side pair that `messageId` is in: both become plain versions of a reply. */
  settleComparison(messageId: string): Promise<void>
  /** Ends the branch on screen at `messageId`, so a new message follows it (Regenerate). */
  setLeaf(chatId: string, messageId: string | null): Promise<void>
  /**
   * Whether a sent PDF goes as its text from now on, rather than the file (6.22). Resolves to its
   * message, or null when there's no such PDF.
   */
  setPdfAsText(attachmentId: string, asText: boolean): Promise<{ chatId: string; messageId: string } | null>
  /**
   * Adds an attachment to a message already saved: a picture the model made, to its reply (14.6).
   * Resolves to the attachment's ID. Throws if the message is gone.
   */
  addAttachment(messageId: string, attachment: NewAttachment): Promise<string>
  /** The chat and message a sent attachment is in, and what kind it is. Null when it's gone. */
  attachmentOwner(attachmentId: string): Promise<{ chatId: string; messageId: string; kind: AttachmentKind } | null>
  /** Saves text beside a sent attachment, read in its place: an image's description (6.29). */
  setAttachmentText(attachmentId: string, text: string): Promise<void>
  /** A sent PDF's text and what's in it, read again: a scan read after it was sent (8.9). */
  setPdfText(attachmentId: string, text: string, info: PdfInfo): Promise<void>
  /** A sent Office file's text and what's in it, read again: one sent before 8.10 had its pictures. */
  setDocumentText(attachmentId: string, text: string, info: DocumentInfo): Promise<void>
  /**
   * Whether a sent Word or PowerPoint file's pictures go from now on (8.10). Resolves to its
   * message, or null when there's no such file.
   */
  setDocumentPictures(attachmentId: string, send: boolean): Promise<{ chatId: string; messageId: string } | null>
  /** Sends a long document whole from now on (true), or has it searched (9.18). Null when it isn't in a chat. */
  setSendWhole(attachmentId: string, whole: boolean): Promise<{ chatId: string; messageId: string } | null>
  /** Bookmarks a message or an image in one (11.12), or takes it off. Null if it's gone. */
  setBookmark(target: BookmarkTarget, on: boolean): Promise<{ chatId: string } | null>
  /** Every bookmark in chats that aren't deleted, newest first. */
  listBookmarks(): Promise<Bookmark[]>
  /** An attachment's contents, and for a PDF the text read from it (empty for a scan). */
  getAttachmentData(
    id: string,
  ): Promise<{ kind: AttachmentKind; mediaType: string; data: Uint8Array; text: string | null } | null>

  search(query: string): Promise<SearchResult[]>
  /** The chats whose messages link `chatId` in (8.4), most recently active first, itself left out. */
  linkedFrom(chatId: string): Promise<{ id: string; title: string }[]>
  /** The text of your latest messages across all chats, newest first, each once. For ↑ in the composer. */
  listSentTexts(limit: number): Promise<string[]>
  /**
   * Calls `listener` after each write with the chat it touched: the chat itself or its messages.
   * Returns a function that stops it. A store that syncs would report changes made elsewhere too.
   */
  onChange(listener: (chatId: string) => void): () => void
  /** Your saved prompts, by name. They're yours like chats are, so they live and sync with them. */
  listPrompts(): Promise<SavedPrompt[]>
  /** One saved prompt, or null if it's gone. */
  getPrompt(id: string): Promise<SavedPrompt | null>
  createPrompt(name: string): Promise<SavedPrompt>
  /** Notes that a scheduled prompt ran (9.15): its next run is a time due after `at`. */
  markScheduled(id: string, at: number): Promise<void>
  updatePrompt(id: string, patch: SavedPromptPatch): Promise<SavedPrompt>
  deletePrompt(id: string): Promise<void>

  /** Your memory: facts sent with every chat that uses it, oldest first. */
  listMemories(): Promise<Memory[]>
  addMemory(text: string): Promise<Memory>
  updateMemory(id: string, text: string): Promise<void>
  deleteMemory(id: string): Promise<void>

  /** What's pinned to a chat, oldest first. */
  listPins(chatId: string): Promise<Pin[]>
  addPin(chatId: string, pin: Pick<Pin, 'name' | 'text' | 'messageId'>): Promise<Pin>
  updatePin(id: string, patch: PinPatch): Promise<Pin>
  /** Resolves to the pin as it was, so its chat can be told. */
  deletePin(id: string): Promise<Pin>

  /**
   * Clipboard history (10.3): adds what you copied (again, it moves to the top), keeping the newest
   * `keep.count` from `keep.since` on.
   */
  addClipboardEntry(
    entry: {
      signature: string
      kind: 'text' | 'image'
      text?: string
      image?: Uint8Array
      preview: string
      size: number
    },
    keep: { count: number; since: number },
  ): Promise<void>
  /** What you copied from `since` on, newest first, without the images. */
  listClipboardEntries(since: number): Promise<ClipboardEntry[]>
  getClipboardEntry(
    id: string,
  ): Promise<{ kind: 'text' | 'image'; text: string | null; image: Uint8Array | null } | null>
  clearClipboardHistory(): Promise<void>
  /** Deletes what's past the newest `keep.count` or older than `keep.since`, without adding (Review 2). */
  pruneClipboardHistory(keep: { count: number; since: number }): Promise<void>
  /** Personas, by name. */
  listPersonas(): Promise<Persona[]>
  createPersona(name: string, systemPrompt: string): Promise<Persona>
  updatePersona(id: string, patch: PersonaPatch): Promise<Persona>
  deletePersona(id: string): Promise<void>

  /** Projects (8.6), by name. */
  listProjects(): Promise<Project[]>
  createProject(name: string, folder: string, agentFiles?: boolean): Promise<Project>
  updateProject(id: string, patch: ProjectPatch): Promise<Project>
  deleteProject(id: string): Promise<void>
  /** Attachment data, served like a message's (getAttachmentData). Throws if the prompt is gone. */
  addPromptAttachment(promptId: string, attachment: AttachmentInput): Promise<void>
  removePromptAttachment(id: string): Promise<void>
  /**
   * Saves a saved prompt's image's description for models that can't see (6.37). False when the
   * image was removed meanwhile, so there's nothing to save it on.
   */
  setPromptAttachmentText(id: string, text: string): Promise<boolean>
  /** Marks messages left 'streaming' by a crash or quit, or stopped by sleep (12.26), as interrupted. */
  recoverInterrupted(): Promise<void>
  /**
   * Removes for good whatever was deleted more than KEEP_DELETED_FOR ago, attachments included.
   * With `keepChatsFor` (ms, 7.3), it also erases every chat whose last message is older than that,
   * apart from those in `spare` (the one on screen, one replying), and what was deleted from chats
   * more than KEEP_DELETED_BRIEFLY_FOR ago.
   */
  purgeDeleted(keepChatsFor?: number | null, spare?: string[]): Promise<void>
  /** Everything Export everything (11.4) writes, from saved chats; or `chatIds` alone (11.8). */
  exportRows(chatIds?: string[]): ExportRows
  /** A file's bytes, for an export. Null if it's gone. */
  exportBlob(table: BlobTable, id: string): Uint8Array | null
  /** What importing `rows` would add: what isn't here yet (planImport). */
  planImport(rows: ExportRows): ImportPlan
  /** Adds what the plan says, with each file's bytes from `blob`. Resolves to what Undo takes back. */
  applyImport(plan: ImportPlan, blob: (table: BlobTable, id: string) => Uint8Array | null): ImportUndo
  /** Takes an import back. */
  undoImport(undo: ImportUndo): void
  /** How many chats have had no message for `ms`: what purgeDeleted(ms, spare) would erase. */
  countUnusedChats(ms: number, spare?: string[]): Promise<number>
  /** Keeps one model call's usage for good (core/ai/usage-meter.ts). */
  logUsage(entry: UsageEntry): Promise<void>
  /** Adds a tool run to the tool log (9.3). A temporary chat's aren't kept. */
  addToolRun(run: ToolRun): Promise<void>
  /** The tool log, newest first: `chatId`'s or every chat's, of `toolName` or every tool. */
  listToolRuns(filter?: { chatId?: string; toolName?: string; limit?: number }): Promise<ToolRun[]>
  /** Logged usage from `since` on, oldest first. */
  listUsage(since: number): Promise<UsageEntry[]>
  close(): void
}
