import { chatToMarkdown, markdownFileName, partOfChat, type ChatPart } from '@shared/markdown'
import { modelName } from '@shared/model-ref'
import type { ModelInfo } from '@shared/types'
import type { ChatStore } from '../storage/chat-store'

/**
 * A chat as a Markdown file, for Export… and Open in editor: what to write and what to call it.
 * `part` is all of it, or part of it (11.10), from the branch on screen.
 */
export async function chatAsMarkdown(
  store: Pick<ChatStore, 'getChat' | 'listMessages'>,
  models: ModelInfo[],
  chatId: string,
  part: ChatPart = { kind: 'whole' },
): Promise<{ fileName: string; markdown: string }> {
  const chat = await store.getChat(chatId)
  if (!chat) throw new Error('That chat has been deleted.')
  const messages = partOfChat(await store.listMessages(chatId), part)
  if (!messages) throw new Error('That message has been deleted.')
  const markdown = chatToMarkdown(chat, messages, (ref) => modelName(models, ref))
  return { fileName: markdownFileName(chat.title), markdown }
}
