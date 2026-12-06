import type { Message } from './types'

/**
 * A message you send while a reply streams waits in a queue, and goes when the chat is free. One
 * per chat: sending another joins it to the first.
 */
export interface QueuedDraft<A> {
  text: string
  attachments: A[]
}

/** Two drafts as one: the texts a blank line apart, the attachments in order. */
export const joinDrafts = <A>(first: QueuedDraft<A>, second: QueuedDraft<A>): QueuedDraft<A> => ({
  text: [first.text, second.text].filter(Boolean).join('\n\n'),
  attachments: [...first.attachments, ...second.attachments],
})

/**
 * Whether the message queued at `queuedAt` goes once the chat is free. Not after a reply you
 * stopped or that failed: you may want to change what you asked, so it goes back to the composer
 * instead. A reply that ended before you queued (you queued during a Compact) doesn't count.
 */
export function sendsQueued(messages: Message[], queuedAt: number): boolean {
  const last = messages.at(-1)
  const failed = last?.role === 'assistant' && (last.status === 'stopped' || last.status === 'error')
  return !(failed && last.updatedAt >= queuedAt)
}
