import { execFile } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { ApiGroups } from '@shared/api'
import { messageText } from '@shared/message-parts'
import { parseReply } from '@shared/structured'
import { isSelectionMessage } from '@core/ai/prompts/selection'
import { actOn } from '@core/ai/reply-actions'
import { addReminderFrom } from '@core/ai/tools/mac-calendar'
import { runShortcut } from '@core/ai/tools/shortcuts'
import type { AppContext } from '../app-context'
import { checkAttachments } from '../attachments'

/** How far back ↑ in the composer goes. */
const HISTORY_SIZE = 100

export const messagesApi = ({ chats, store, eventKit }: AppContext): ApiGroups['messages'] => ({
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
  stopSubagent: async (chatId, toolCallId) => chats.stopSubagent(chatId, toolCallId),
  runningWorkers: async () => chats.runningWorkers(),
  keepGoing: async (chatId, yes) => chats.keepGoing(chatId, yes),
  // You pressed the card's button, so it doesn't ask again (9.22).
  act: async (chatId, messageId) => {
    const message = (await chats.listMessages(chatId)).find((m) => m.id === messageId)
    const action = message?.format?.action
    if (!message || !action) throw new Error('That reply has nothing to do.')
    const data = parseReply(messageText(message))
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('That reply isn’t data to act on.')
    return actOn(action, data as Record<string, unknown>, {
      dir: join(tmpdir(), 'pockagent-actions'),
      open: async (file, app) => void (await promisify(execFile)('/usr/bin/open', ['-a', app, file])),
      runShortcut: (name, input) => runShortcut(name, input, new AbortController().signal),
      // Reminders opens no file, so it's added through EventKit (9.10), at once, with Undo.
      ...(eventKit && { addReminder: (fields) => addReminderFrom(eventKit, fields) }),
    })
  },
  undoReminder: async (reminderId) => {
    if (!eventKit) throw new Error('Reminders can only be used on a Mac.')
    await eventKit.removeReminder(reminderId)
  },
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
  compact: (chatId, keep) => chats.compact(chatId, typeof keep === 'string' ? keep : undefined),
  askAside: (chatId, id, question) => chats.askAside(chatId, String(id), String(question)),
  stopAside: async (chatId, id) => chats.stopAside(chatId, String(id)),
  addAside: (chatId, id) => chats.addAside(chatId, id),
})
