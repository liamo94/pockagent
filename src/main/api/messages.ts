import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'
import { checkAttachments } from '../attachments'

export const messagesApi = ({ chats }: AppContext): ApiGroups['messages'] => ({
  list: (chatId) => chats.listMessages(chatId),
  send: async (chatId, text, attachments) => {
    checkAttachments(attachments)
    await chats.send(chatId, text, attachments)
  },
  stop: async (chatId) => chats.stop(chatId),
  regenerate: (chatId) => chats.regenerate(chatId),
  editLast: (chatId, text) => chats.editLast(chatId, text),
  continueReply: (chatId) => chats.continueReply(chatId),
  contextSize: (chatId) => chats.contextSize(chatId),
  summarise: (chatId) => chats.summarise(chatId),
  compact: (chatId) => chats.compact(chatId),
})
