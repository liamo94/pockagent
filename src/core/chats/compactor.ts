import { textParts } from '@shared/message-parts'
import type { AppEvent, Chat, Message } from '@shared/types'
import { buildContext } from '../ai/context/build-context'
import { planCompaction } from '../ai/context/compaction'
import type { Summariser } from '../ai/context/summariser'
import type { ChatStore } from '../storage/chat-store'

/**
 * Compacts chats: summarises the messages before your latest one and saves the summary just
 * above it, where it stands in for them from then on. See docs/concepts/compaction.md.
 */
export class Compactor {
  constructor(
    private deps: {
      store: ChatStore
      summariser: Summariser
      emit: (event: AppEvent) => void
    },
  ) {}

  /** The saved summary, or null when there's nothing older to summarise. */
  async compact(chat: Chat, messages: Message[], signal?: AbortSignal): Promise<Message | null> {
    const { store, summariser, emit } = this.deps
    const plan = planCompaction(messages)
    if (!plan) return null
    emit({ type: 'compacting', chatId: chat.id, active: true })
    try {
      const { messages: turns } = await buildContext({
        messages: plan.turns,
        systemPrompt: '',
        loadAttachment: (id) => store.getAttachmentData(id),
      })
      const summary = await summariser.summarise({
        chatModel: chat.model,
        messages: turns,
        previous: plan.previous,
        signal,
      })
      signal?.throwIfAborted()
      const message = await store.addMessage({
        chatId: chat.id,
        role: 'summary',
        parts: textParts(summary.text),
        model: summary.model,
        usage: summary.usage,
        before: plan.before.id,
      })
      emit({ type: 'messages-changed', chatId: chat.id })
      return message
    } finally {
      emit({ type: 'compacting', chatId: chat.id, active: false })
    }
  }
}
