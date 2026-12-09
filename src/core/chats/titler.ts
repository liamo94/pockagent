import { generateText } from 'ai'
import { sameModel } from '@shared/model-ref'
import { leastThinking, roomFor } from '@shared/reasoning'
import type { Chat } from '@shared/types'
import { pickSmallModel } from '../ai/models/model-lists'
import type { ProviderRegistry } from '../ai/models/registry'
import { PROMPTS } from '../ai/prompts'
import type { ChatStore } from '../storage/chat-store'

export const firstLine = (text: string, max: number): string => {
  const line = text.trim().split('\n')[0] ?? ''
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

/** A few words. */
const TITLE_TOKENS = 30

/** Names chats: a small, cheap model reads the first exchange and suggests a few words. */
export class Titler {
  constructor(
    private deps: {
      store: ChatStore
      providers: Pick<ProviderRegistry, 'languageModel' | 'models' | 'listedModels'>
    },
  ) {}

  async write(chat: Chat, question: string, reply: string): Promise<void> {
    const { store, providers } = this.deps
    try {
      // From the models you can see; the chat's own, when that's the one, may not be listed.
      const small = pickSmallModel(await providers.listedModels(), chat.model)
      const reasoning = leastThinking((await providers.models()).find((m) => sameModel(m, small)))
      const { text } = await generateText({
        model: await providers.languageModel(small, { kind: 'title', chatId: chat.id }),
        instructions: PROMPTS.title,
        reasoning,
        prompt: `User: ${question.slice(0, 2000)}\n\nAssistant: ${reply.slice(0, 1000)}`,
        maxOutputTokens: roomFor(TITLE_TOKENS, reasoning),
      })
      const title = firstLine(text.replace(/^[\s"'“”‘’]+|[\s"'“”‘’.]+$/g, ''), 60)
      const current = await store.getChat(chat.id)
      // You may have renamed it while the title was being written.
      if (title && current?.titleSource === 'pending') {
        await store.updateChat(chat.id, { title, titleSource: 'auto' })
      }
    } catch {
      // The first-message title stays; no need to bother you about it.
    }
  }
}
