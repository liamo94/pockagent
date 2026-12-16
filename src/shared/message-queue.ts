import type { Message, ReplyFormat } from './types'

/**
 * A message you send while a reply streams waits in a queue, and goes when the chat is free. One
 * per chat: sending another joins it to the first.
 */
export interface QueuedDraft<A> {
  text: string
  attachments: A[]
  /** The shape its reply has to fit, from a saved prompt (structured output). */
  format?: ReplyFormat | null
}

/** Two drafts as one: the texts a blank line apart, the attachments in order, the first's shape. */
export const joinDrafts = <A>(first: QueuedDraft<A>, second: QueuedDraft<A>): QueuedDraft<A> => {
  const format = first.format ?? second.format
  return {
    text: [first.text, second.text].filter(Boolean).join('\n\n'),
    attachments: [...first.attachments, ...second.attachments],
    ...(format ? { format } : {}),
  }
}

/**
 * Whether the message queued at `queuedAt` goes once the chat is free. Not after a reply you
 * stopped or that failed: you may want to change what you asked, so it goes back to the composer
 * instead. A reply still marked streaming when the chat is free broke off, so it counts as failed.
 * A reply that ended before you queued (you queued during a Compact) doesn't count.
 */
/**
 * Whether the chat's last reply was stopped by the Mac's sleep (12.26) and will carry on by itself:
 * a message queued behind it waits for that, rather than going now or coming back.
 */
export function waitsForWake(messages: Message[]): boolean {
  const last = messages.at(-1)
  return last?.role === 'assistant' && last.status === 'stopped' && last.finishReason === 'slept'
}

export function sendsQueued(messages: Message[], queuedAt: number): boolean {
  const last = messages.at(-1)
  const unfinished: Message['status'][] = ['stopped', 'error', 'streaming']
  const failed = last?.role === 'assistant' && unfinished.includes(last.status)
  return !(failed && last.updatedAt >= queuedAt)
}
