import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const chatsApi = ({ store, chats, providers }: AppContext): ApiGroups['chats'] => ({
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
  viewing: (chatId) => chats.setViewing(chatId),
})
