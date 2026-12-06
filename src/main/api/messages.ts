import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'
import { checkAttachments } from '../attachments'

/** How far back ↑ in the composer goes. */
const HISTORY_SIZE = 100

export const messagesApi = ({ chats, store }: AppContext): ApiGroups['messages'] => ({
  list: (chatId) => chats.listMessages(chatId),
  history: () => store.listSentTexts(HISTORY_SIZE),
  send: async (chatId, text, attachments) => {
    checkAttachments(attachments)
    await chats.send(chatId, text, attachments)
  },
  stop: async (chatId) => chats.stop(chatId),
  regenerate: (chatId) => chats.regenerate(chatId),
  editLast: (chatId, text) => chats.editLast(chatId, text),
  continueReply: (chatId) => chats.continueReply(chatId),
  summarise: (chatId) => chats.summarise(chatId),
  compact: (chatId) => chats.compact(chatId),
})
