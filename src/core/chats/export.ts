import { chatToMarkdown, markdownFileName } from '@shared/markdown'
import { sameModel } from '@shared/model-ref'
import type { ModelInfo } from '@shared/types'
import type { ChatStore } from '../storage/chat-store'

/** A chat as a Markdown file, for Export chat and Open in editor: what to write and what to call it. */
export async function chatAsMarkdown(
  store: Pick<ChatStore, 'getChat' | 'listMessages'>,
  models: ModelInfo[],
  chatId: string,
): Promise<{ fileName: string; markdown: string }> {
  const chat = await store.getChat(chatId)
  if (!chat) throw new Error('That chat has been deleted.')
  const messages = await store.listMessages(chatId)
  const markdown = chatToMarkdown(chat, messages, (ref) => models.find((m) => sameModel(m, ref))?.name ?? ref.modelId)
  return { fileName: markdownFileName(chat.title), markdown }
}
