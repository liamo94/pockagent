import { mkdir, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { app } from 'electron'
import { chatAsMarkdown } from '@core/chats/export'
import type { ApiGroups } from '@shared/api'
import { readFilter } from '@shared/chat-filter'
import { keepChatsFor } from '@shared/settings'
import type { AppContext } from '../app-context'
import { MAX_TEXT_BYTES } from '../attachments'
import { openInEditor } from '../editor'

/** Where "Open chat in editor" writes a chat's copy: a folder per chat, so two chats with the same title don't collide. */
/** Where copies of a chat for other apps go (its editor copy, its handoff), removed with the chat. */
export const editorCopies = (chatId: string): string => join(app.getPath('temp'), 'pockagent', chatId)

export const chatsApi = ({ store, chats, providers, settings, chatWindow, state }: AppContext): ApiGroups['chats'] => ({
  list: () => store.listChats(),
  create: async (start) => {
    const chosen = start?.model ?? (await providers.defaultModel())
    if (!chosen) throw new Error('Add an API key or connect Claude Code first.')
    const reasoning = start?.reasoning ?? settings.settings.newChatThinking
    const { systemPrompt, personaId, temporary, previousModel, folder } = start ?? {}
    return store.createChat(chosen, { systemPrompt, reasoning, personaId, temporary, previousModel, folder })
  },
  keep: (chatId) => store.keepChat(chatId),
  countUnused: async (keep) => {
    const ms = keepChatsFor(keep)
    return ms === null ? 0 : store.countUnusedChats(ms, chats.inUse())
  },
  rename: async (chatId, title) => {
    await store.updateChat(chatId, { title: title.trim() || 'Untitled', titleSource: 'user' })
  },
  setModel: async (chatId, model) => {
    await store.updateChat(chatId, { model })
  },
  setFolder: async (chatId, folder) => {
    await store.updateChat(chatId, { folder })
  },
  linkText: async (chatId, form) => {
    const chat = await store.getChat(chatId)
    if (!chat) throw new Error('That chat no longer exists.')
    const text =
      form === 'summary'
        ? await chats.summarise(chatId)
        : (await chatAsMarkdown(store, await providers.models(), chatId)).markdown
    // Sending would refuse it, after the chip looked fine; a model with a big room can take more.
    if (Buffer.byteLength(text) > MAX_TEXT_BYTES)
      throw new Error(`“${chat.title}” is too long to send in full. Send its summary instead.`)
    return { title: chat.title, text }
  },
  linkedFrom: (chatId) => store.linkedFrom(chatId),
  // A system prompt you set yourself is no longer the persona's.
  setSystemPrompt: async (chatId, systemPrompt) => {
    await store.updateChat(chatId, { systemPrompt, personaId: null })
  },
  fork: (chatId, messageId) => chats.fork(chatId, messageId),
  moveToNewChat: (chatId) => chats.moveToNewChat(chatId),
  setUsesMemory: async (chatId, usesMemory) => {
    await store.updateChat(chatId, { usesMemory })
  },
  configure: async (chatId, settings) => {
    await store.updateChat(chatId, settings)
  },
  setReasoning: async (chatId, reasoning) => {
    await store.updateChat(chatId, { reasoning })
  },
  delete: async (chatId) => {
    await chats.deleteChat(chatId)
    // The chat's text shouldn't outlive it. Undo doesn't need the copy: opening it again writes a new one.
    await rm(editorCopies(chatId), { recursive: true, force: true })
  },
  restore: (chatId) => store.restoreChat(chatId),
  archive: (chatId) => store.setArchived(chatId, true),
  unarchive: (chatId) => store.setArchived(chatId, false),
  search: (query) => store.search(query),
  filter: async () => state.chatFilter(),
  setFilter: async (filter) => state.setChatFilter(readFilter(filter)),
  export: async (chatId) => {
    const { fileName, markdown } = await chatAsMarkdown(store, await providers.models(), chatId)
    const path = await chatWindow.saveDialog({
      defaultPath: join(app.getPath('downloads'), fileName),
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    })
    if (!path) return null
    await writeFile(path, markdown)
    return basename(path)
  },
  openInEditor: async (chatId) => {
    const { fileName, markdown } = await chatAsMarkdown(store, await providers.models(), chatId)
    // A fresh copy each time. Emptied first, so a renamed chat doesn't leave its old copy behind.
    const dir = editorCopies(chatId)
    await rm(dir, { recursive: true, force: true })
    await mkdir(dir, { recursive: true })
    const path = join(dir, fileName)
    await writeFile(path, markdown)
    return openInEditor(path, settings.settings.editor)
  },
  viewing: (chatId) => chats.setViewing(chatId),
  info: (chatId) => chats.info(chatId),
  countTokens: (chatId) => chats.countTokens(chatId),
})
