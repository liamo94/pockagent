import { textParts } from '@shared/message-parts'
import type { AppEvent, Chat, Message } from '@shared/types'
import { buildContext } from '../ai/context/build-context'
import type { CompactionPlan } from '../ai/context/compaction'
import type { Summariser } from '../ai/context/summariser'
import type { ChatStore } from '../storage/chat-store'

/**
 * Compacts chats: summarises the messages before your latest one and saves the summary just
 * above it, where it stands in for them from then on. ChatRunner plans it (planCompaction) and
 * shows the chat as compacting meanwhile. See docs/concepts/compaction.md.
 */
export class Compactor {
  constructor(
    private deps: {
      store: ChatStore
      summariser: Summariser
      emit: (event: AppEvent) => void
    },
  ) {}

  /** Writes the summary `plan` asks for and saves it. `keep`: what you asked it to keep. */
  async compact(chat: Chat, plan: CompactionPlan, signal?: AbortSignal, keep?: string): Promise<Message> {
    const { store, summariser, emit } = this.deps
    const { messages: turns } = await buildContext({
      messages: plan.turns,
      systemPrompt: '',
      loadAttachment: (id) => store.getAttachmentData(id),
    })
    const summary = await summariser.summarise({
      chatId: chat.id,
      chatModel: chat.model,
      messages: turns,
      previous: plan.previous,
      signal,
      ...(keep?.trim() && { keep: keep.trim() }),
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
  }
}
