import type { Chat, ModelRef, SearchResult } from '@shared/types'
import type { ChatPatch, ChatStore, MessagePatch, NewChatSettings, NewMessage } from './chat-store'
import type { SqliteChatStore } from './sqlite-chat-store'

/** How long a temporary chat you left can still be brought back (Undo), before it's erased. */
export const UNDO_TEMPORARY_FOR = 30_000

/**
 * Saved chats on disk, and temporary ones (7.2) in a second, in-memory database, behind the one
 * ChatStore everything else uses. A temporary chat never touches the disk: when you leave it,
 * it's deleted, and erased for good once Undo has had its time; quitting (or a crash) takes it
 * with the memory. Each call goes to the store that holds the chat, message, attachment or pin
 * it names. Search, ↑'s history, prompts, personas, memory and the usage log are the saved
 * store's: a temporary chat isn't searched, but it still reads your memory, and its cost is
 * logged (tokens and model, no text) so spending limits count it.
 */
export class WithTemporaryChats implements ChatStore {
  private erasing = new Map<string, ReturnType<typeof setTimeout>>()

  constructor(
    private saved: SqliteChatStore,
    private temporary: SqliteChatStore,
    private undoFor = UNDO_TEMPORARY_FOR,
  ) {}

  /** The store holding `id`, by what it is. */
  private holding(kind: 'chat' | 'message' | 'attachment' | 'pin', id: string): SqliteChatStore {
    return this.temporary.holds(kind, id) ? this.temporary : this.saved
  }
  private chat = (id: string): SqliteChatStore => this.holding('chat', id)

  async listChats(): Promise<Chat[]> {
    // Newest first across both, as each lists its own.
    const chats = [...(await this.temporary.listChats()), ...(await this.saved.listChats())]
    return chats.sort((a, b) => b.lastActiveAt - a.lastActiveAt)
  }
  countSavedChats = (): Promise<number> => this.saved.countSavedChats()
  getChat = (id: string): Promise<Chat | null> => this.chat(id).getChat(id)
  createChat(model: ModelRef, settings: NewChatSettings = {}): Promise<Chat> {
    return (settings.temporary ? this.temporary : this.saved).createChat(model, settings)
  }
  updateChat = (id: string, patch: ChatPatch): Promise<Chat> => this.chat(id).updateChat(id, patch)
  worktreeTops = async (): Promise<string[]> => [
    ...(await this.temporary.worktreeTops()),
    ...(await this.saved.worktreeTops()),
  ]
  setArchived = (id: string, archived: boolean): Promise<void> => this.chat(id).setArchived(id, archived)
  /** A temporary chat is never archived: no list shows it. */
  setArchivedMany = (ids: string[], archived: boolean, at?: number): Promise<void> =>
    this.saved.setArchivedMany(ids, archived, at)
  /** A temporary chat is never snoozed: no list shows it, and it's gone once you leave it. */
  setSnoozed = (ids: string[], until: number | null, top?: boolean): Promise<void> =>
    this.saved.setSnoozed(ids, until, top)
  snoozedChats = (): Promise<{ id: string; until: number }[]> => this.saved.snoozedChats()
  setPinned = (id: string, pinned: boolean): Promise<void> => this.chat(id).setPinned(id, pinned)
  /** A temporary chat is never pinned: no list shows it. */
  orderPinned = (ids: string[]): Promise<void> => this.saved.orderPinned(ids)
  /** A temporary chat is never tagged: no list shows it. */
  tagChats = (ids: string[], tag: string, on: boolean): Promise<void> => this.saved.tagChats(ids, tag, on)
  renameTag = (from: string, to: string): Promise<void> => this.saved.renameTag(from, to)
  deleteTag = (tag: string): Promise<string[]> => this.saved.deleteTag(tag)

  async deleteChat(id: string): Promise<void> {
    const store = this.chat(id)
    await store.deleteChat(id)
    if (store !== this.temporary) return
    // Undo can bring it back for a while; then it's gone for good.
    clearTimeout(this.erasing.get(id))
    const timer = setTimeout(() => {
      this.erasing.delete(id)
      this.temporary.eraseChat(id)
    }, this.undoFor)
    timer.unref?.()
    this.erasing.set(id, timer)
  }

  async restoreChat(id: string): Promise<void> {
    clearTimeout(this.erasing.get(id))
    this.erasing.delete(id)
    // Undo held open past its time (hovering the toast keeps it): nothing to open.
    if (!this.temporary.holds('chat', id) && !this.saved.holds('chat', id)) {
      throw new Error('That temporary chat is gone: it was erased once Undo had had its time.')
    }
    await this.chat(id).restoreChat(id)
  }

  /** Copies a temporary chat's rows to disk, as they are, then erases it from memory. */
  async keepChat(id: string): Promise<void> {
    if (!this.temporary.holds('chat', id)) return
    clearTimeout(this.erasing.get(id))
    this.erasing.delete(id)
    this.saved.addChatRows(this.temporary.chatRows(id))
    this.temporary.eraseChat(id)
  }

  listMessages: ChatStore['listMessages'] = (chatId, options) => this.chat(chatId).listMessages(chatId, options)
  addMessage = (input: NewMessage): ReturnType<ChatStore['addMessage']> => this.chat(input.chatId).addMessage(input)
  updateMessage = (id: string, patch: MessagePatch): ReturnType<ChatStore['updateMessage']> =>
    this.holding('message', id).updateMessage(id, patch)
  deleteMessagesFrom: ChatStore['deleteMessagesFrom'] = (chatId, messageId) =>
    this.chat(chatId).deleteMessagesFrom(chatId, messageId)
  deleteVersion: ChatStore['deleteVersion'] = (chatId, messageId) => this.chat(chatId).deleteVersion(chatId, messageId)
  restoreVersion: ChatStore['restoreVersion'] = (chatId, deleted) => this.chat(chatId).restoreVersion(chatId, deleted)
  siblingsOf: ChatStore['siblingsOf'] = (messageId) => this.holding('message', messageId).siblingsOf(messageId)
  showBranch: ChatStore['showBranch'] = (chatId, messageId) => this.chat(chatId).showBranch(chatId, messageId)
  compare: ChatStore['compare'] = (a, b) => this.holding('message', a).compare(a, b)
  settleComparison: ChatStore['settleComparison'] = (messageId) =>
    this.holding('message', messageId).settleComparison(messageId)
  setLeaf: ChatStore['setLeaf'] = (chatId, messageId) => this.chat(chatId).setLeaf(chatId, messageId)
  setPdfAsText: ChatStore['setPdfAsText'] = (id, asText) => this.holding('attachment', id).setPdfAsText(id, asText)
  addAttachment: ChatStore['addAttachment'] = (messageId, attachment) =>
    this.holding('message', messageId).addAttachment(messageId, attachment)
  attachmentOwner: ChatStore['attachmentOwner'] = (id) => this.holding('attachment', id).attachmentOwner(id)
  setAttachmentText: ChatStore['setAttachmentText'] = (id, text) =>
    this.holding('attachment', id).setAttachmentText(id, text)
  setPdfText: ChatStore['setPdfText'] = (id, text, info) => this.holding('attachment', id).setPdfText(id, text, info)
  setDocumentText: ChatStore['setDocumentText'] = (id, text, info) =>
    this.holding('attachment', id).setDocumentText(id, text, info)
  setDocumentPictures: ChatStore['setDocumentPictures'] = (id, send) =>
    this.holding('attachment', id).setDocumentPictures(id, send)
  setSendWhole: ChatStore['setSendWhole'] = (id, whole) => this.holding('attachment', id).setSendWhole(id, whole)
  setBookmark: ChatStore['setBookmark'] = (target, on) =>
    this.holding(target.kind === 'image' ? 'attachment' : 'message', target.id).setBookmark(target, on)
  /** A temporary chat's too, while it's open; they go with it, or come along when you keep it. */
  listBookmarks: ChatStore['listBookmarks'] = async () =>
    [...(await this.temporary.listBookmarks()), ...(await this.saved.listBookmarks())].sort(
      (a, b) => b.bookmarkedAt - a.bookmarkedAt,
    )
  getAttachmentData: ChatStore['getAttachmentData'] = (id) => this.holding('attachment', id).getAttachmentData(id)

  /** Saved chats only: a temporary chat isn't searched. */
  search = (query: string): Promise<SearchResult[]> => this.saved.search(query)
  linkedFrom = async (chatId: string): Promise<{ id: string; title: string }[]> => [
    ...(await this.temporary.linkedFrom(chatId)),
    ...(await this.saved.linkedFrom(chatId)),
  ]
  listSentTexts: ChatStore['listSentTexts'] = (limit) => this.saved.listSentTexts(limit)

  onChange(listener: (chatId: string) => void): () => void {
    const stops = [this.saved.onChange(listener), this.temporary.onChange(listener)]
    return () => stops.forEach((stop) => stop())
  }

  listPrompts: ChatStore['listPrompts'] = () => this.saved.listPrompts()
  getPrompt: ChatStore['getPrompt'] = (id) => this.saved.getPrompt(id)
  createPrompt: ChatStore['createPrompt'] = (name) => this.saved.createPrompt(name)
  updatePrompt: ChatStore['updatePrompt'] = (id, patch) => this.saved.updatePrompt(id, patch)
  markScheduled: ChatStore['markScheduled'] = (id, at) => this.saved.markScheduled(id, at)
  deletePrompt: ChatStore['deletePrompt'] = (id) => this.saved.deletePrompt(id)
  addPromptAttachment: ChatStore['addPromptAttachment'] = (id, attachment) =>
    this.saved.addPromptAttachment(id, attachment)
  removePromptAttachment: ChatStore['removePromptAttachment'] = (id) => this.saved.removePromptAttachment(id)
  setPromptAttachmentText: ChatStore['setPromptAttachmentText'] = (id, text) =>
    this.saved.setPromptAttachmentText(id, text)

  listMemories: ChatStore['listMemories'] = () => this.saved.listMemories()
  addMemory: ChatStore['addMemory'] = (text) => this.saved.addMemory(text)
  updateMemory: ChatStore['updateMemory'] = (id, text) => this.saved.updateMemory(id, text)
  deleteMemory: ChatStore['deleteMemory'] = (id) => this.saved.deleteMemory(id)

  listPins: ChatStore['listPins'] = (chatId) => this.chat(chatId).listPins(chatId)
  addPin: ChatStore['addPin'] = (chatId, pin) => this.chat(chatId).addPin(chatId, pin)
  updatePin: ChatStore['updatePin'] = (id, patch) => this.holding('pin', id).updatePin(id, patch)
  deletePin: ChatStore['deletePin'] = (id) => this.holding('pin', id).deletePin(id)

  addClipboardEntry: ChatStore['addClipboardEntry'] = (entry, keep) => this.saved.addClipboardEntry(entry, keep)
  listClipboardEntries: ChatStore['listClipboardEntries'] = (since) => this.saved.listClipboardEntries(since)
  getClipboardEntry: ChatStore['getClipboardEntry'] = (id) => this.saved.getClipboardEntry(id)
  clearClipboardHistory: ChatStore['clearClipboardHistory'] = () => this.saved.clearClipboardHistory()
  pruneClipboardHistory: ChatStore['pruneClipboardHistory'] = (keep) => this.saved.pruneClipboardHistory(keep)
  listPersonas: ChatStore['listPersonas'] = () => this.saved.listPersonas()
  createPersona: ChatStore['createPersona'] = (name, systemPrompt) => this.saved.createPersona(name, systemPrompt)
  updatePersona: ChatStore['updatePersona'] = (id, patch) => this.saved.updatePersona(id, patch)
  deletePersona: ChatStore['deletePersona'] = (id) => this.saved.deletePersona(id)

  listProjects: ChatStore['listProjects'] = () => this.saved.listProjects()
  createProject: ChatStore['createProject'] = (name, folder, agentFiles) =>
    this.saved.createProject(name, folder, agentFiles)
  updateProject: ChatStore['updateProject'] = (id, patch) => this.saved.updateProject(id, patch)
  deleteProject: ChatStore['deleteProject'] = (id) => this.saved.deleteProject(id)

  /** The in-memory store starts empty each launch, so only the saved one has anything to recover or purge. */
  recoverInterrupted: ChatStore['recoverInterrupted'] = () => this.saved.recoverInterrupted()
  purgeDeleted: ChatStore['purgeDeleted'] = (keepChatsFor, spare) => this.saved.purgeDeleted(keepChatsFor, spare)
  /** Saved chats only: a temporary chat isn't exported, and an import adds saved ones. */
  exportRows: ChatStore['exportRows'] = (chatIds) => this.saved.exportRows(chatIds)
  exportBlob: ChatStore['exportBlob'] = (table, id) => this.saved.exportBlob(table, id)
  planImport: ChatStore['planImport'] = (rows) => this.saved.planImport(rows)
  applyImport: ChatStore['applyImport'] = (plan, blob) => this.saved.applyImport(plan, blob)
  undoImport: ChatStore['undoImport'] = (undo) => this.saved.undoImport(undo)
  countUnusedChats: ChatStore['countUnusedChats'] = (ms, spare) => this.saved.countUnusedChats(ms, spare)
  /** What was spent stays spent, a temporary chat's too, noted as one (11.5): the chat itself goes. */
  logUsage: ChatStore['logUsage'] = (entry) =>
    this.saved.logUsage(this.temporary.holds('chat', entry.chatId) ? { ...entry, temporary: true } : entry)
  /** A temporary chat's tool runs aren't kept (9.3), as nothing of it is. */
  addToolRun: ChatStore['addToolRun'] = async (run) => {
    if (!this.temporary.holds('chat', run.chatId)) await this.saved.addToolRun(run)
  }
  listToolRuns: ChatStore['listToolRuns'] = (filter) => this.saved.listToolRuns(filter)
  listUsage: ChatStore['listUsage'] = (since) => this.saved.listUsage(since)

  close(): void {
    for (const timer of this.erasing.values()) clearTimeout(timer)
    this.saved.close()
    this.temporary.close()
  }
}
