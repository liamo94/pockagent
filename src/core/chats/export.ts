import { chatToMarkdown, markdownFileName, partOfChat, type ChatPart } from '@shared/markdown'
import { modelName } from '@shared/model-ref'
import type { Chat, Message, ModelInfo } from '@shared/types'
import type { ChatStore } from '../storage/chat-store'

/**
 * A chat and its messages to write out. With a `part`, what Export… (11.10) or the vault (11.11)
 * picked from what's on screen, a reply side by side with another included; without, the branch
 * the model sees, for linking the chat (8.4) or handing it on (8.8).
 */
export async function chatPart(
  store: Pick<ChatStore, 'getChat' | 'listMessages'>,
  chatId: string,
  part?: ChatPart,
): Promise<{ chat: Chat; messages: Message[] }> {
  const chat = await store.getChat(chatId)
  if (!chat) throw new Error('That chat has been deleted.')
  const messages = part
    ? partOfChat(await store.listMessages(chatId, { compared: true }), part)
    : await store.listMessages(chatId)
  if (!messages) throw new Error('That message has been deleted.')
  return { chat, messages }
}

/** A chat, or part of it, as a Markdown file, for Export… and Open in editor: what to write and what to call it. */
export async function chatAsMarkdown(
  store: Pick<ChatStore, 'getChat' | 'listMessages'>,
  models: ModelInfo[],
  chatId: string,
  part?: ChatPart,
): Promise<{ fileName: string; markdown: string }> {
  const { chat, messages } = await chatPart(store, chatId, part)
  const markdown = chatToMarkdown(chat, messages, (ref) => modelName(models, ref))
  return { fileName: markdownFileName(chat.title), markdown }
}
