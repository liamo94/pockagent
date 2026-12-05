import { mkdir, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { app } from 'electron'
import { chatAsMarkdown } from '@core/chats/export'
import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'
import { openInEditor } from '../editor'

export const chatsApi = ({ store, chats, providers, settings, chatWindow }: AppContext): ApiGroups['chats'] => ({
  list: () => store.listChats(),
  create: async (model) => {
    const chosen = model ?? (await providers.defaultModel())
    if (!chosen) throw new Error('Add an API key or connect Claude Code first.')
    return store.createChat(chosen)
  },
  rename: async (chatId, title) => {
    await store.updateChat(chatId, { title: title.trim() || 'Untitled', titleSource: 'user' })
  },
  setModel: async (chatId, model) => {
    await store.updateChat(chatId, { model })
  },
  delete: (chatId) => chats.deleteChat(chatId),
  restore: (chatId) => store.restoreChat(chatId),
  archive: (chatId) => store.setArchived(chatId, true),
  unarchive: (chatId) => store.setArchived(chatId, false),
  search: (query) => store.search(query),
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
    // A fresh copy each time, in a folder per chat so two chats with the same title don't collide.
    const dir = join(app.getPath('temp'), 'pockagent', chatId)
    await mkdir(dir, { recursive: true })
    const path = join(dir, fileName)
    await writeFile(path, markdown)
    return openInEditor(path, settings.settings.editor)
  },
  viewing: (chatId) => chats.setViewing(chatId),
})
