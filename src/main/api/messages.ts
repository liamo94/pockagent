import type { ApiGroups } from '@shared/api'
import { isSelectionMessage } from '@core/ai/prompts/selection'
import type { AppContext } from '../app-context'
import { checkAttachments } from '../attachments'

/** How far back ↑ in the composer goes. */
const HISTORY_SIZE = 100

export const messagesApi = ({ chats, store }: AppContext): ApiGroups['messages'] => ({
  list: (chatId) => chats.listMessages(chatId),
  // Messages written by acting on selected text are long and made for you, so they're left out.
  history: async () =>
    (await store.listSentTexts(HISTORY_SIZE * 2)).filter((text) => !isSelectionMessage(text)).slice(0, HISTORY_SIZE),
  send: async (chatId, text, attachments, alongside, format) => {
    checkAttachments(attachments)
    await chats.send(chatId, text, attachments, { alongside, format })
  },
  keep: (chatId, messageId) => chats.keep(chatId, messageId),
  stop: async (chatId) => chats.stop(chatId),
  regenerate: (chatId, messageId, model, fromStart) => chats.regenerate(chatId, messageId, model, !!fromStart),
  steer: async (chatId, text) => chats.steer(chatId, text),
  keepGoing: async (chatId, yes) => chats.keepGoing(chatId, yes),
  answerSignIn: async (chatId, serverId, signIn) => chats.answerSignIn(chatId, serverId, signIn),
  answerFolderServers: async (chatId, allow) => chats.answerFolderServers(chatId, allow),
  edit: (chatId, messageId, text) => chats.edit(chatId, messageId, text),
  switchBranch: (chatId, messageId, step) => chats.switchBranch(chatId, messageId, step),
  deleteVersion: (chatId, messageId) => chats.deleteVersion(chatId, messageId),
  restoreVersion: (chatId, deleted) => chats.restoreVersion(chatId, deleted),
  reveal: (chatId, messageId) => chats.reveal(chatId, messageId),
  continueReply: (chatId) => chats.continueReply(chatId),
  summarise: (chatId) => chats.summarise(chatId),
  recap: (chatId) => chats.recap(chatId),
  compact: (chatId) => chats.compact(chatId),
})
