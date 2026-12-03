import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const chatsApi = ({ store, chats, providers, emit }: AppContext): ApiGroups['chats'] => ({
  list: () => store.listChats(),
  create: async (model) => {
    const chosen = model ?? (await providers.defaultModel())
    if (!chosen) throw new Error('Add an API key or connect Claude Code first.')
    const chat = await store.createChat(chosen)
    emit({ type: 'chats-changed' })
    return chat
  },
  rename: async (chatId, title) => {
    await store.updateChat(chatId, { title: title.trim() || 'Untitled', titleSource: 'user' })
    emit({ type: 'chats-changed' })
  },
  setModel: async (chatId, model) => {
    await store.updateChat(chatId, { model })
    emit({ type: 'chats-changed' })
  },
  delete: (chatId) => chats.deleteChat(chatId),
  restore: async (chatId) => {
    await store.restoreChat(chatId)
    emit({ type: 'chats-changed' })
  },
  archive: async (chatId) => {
    await store.setArchived(chatId, true)
    emit({ type: 'chats-changed' })
  },
  unarchive: async (chatId) => {
    await store.setArchived(chatId, false)
    emit({ type: 'chats-changed' })
  },
  search: (query) => store.search(query),
  viewing: (chatId) => chats.setViewing(chatId),
})
