import { compactionRange } from '@shared/compaction'
import { messageText } from '@shared/message-parts'
import type { Message, ModelLimits } from '@shared/types'
import type { ModelContext } from './build-context'
import { roomToSend } from './context-window'
import { estimateTokens } from './estimate-tokens'

/**
 * Compaction: when a chat gets too long for its model, its older messages are replaced with a
 * summary. The messages stay saved and on screen; the model is sent the summary instead. See
 * docs/concepts/compaction.md.
 */

/**
 * Compact before a request once the estimate passes this share of the room. Below 1 because the
 * estimate can run low, for code especially, and a summary costs less than a failed request.
 */
export const COMPACT_AT = 0.9

export function shouldCompact(tokens: number, limits: ModelLimits): boolean {
  return tokens >= roomToSend(limits) * COMPACT_AT
}

export interface CompactionPlan {
  /** The messages to summarise. */
  turns: Message[]
  /** The summary before them, to fold in. */
  previous: string | undefined
  /** The summary goes just before this message: your latest one. */
  before: Message
}

/**
 * What to summarise: everything before your latest message, back to the last summary. Your latest
 * message and the reply to it stay as they are, so the model still has the exact words it's
 * answering. Null when there's nothing older to summarise.
 */
export function planCompaction(messages: Message[]): CompactionPlan | null {
  // The rule is in shared/ because the UI uses it too, to offer Compact.
  const range = compactionRange(messages)
  if (!range) return null
  const summary = messages[range.from - 1]
  return {
    turns: messages.slice(range.from, range.to).filter((m) => m.role !== 'summary'),
    previous: summary ? messageText(summary) : undefined,
    before: messages[range.to]!,
  }
}

/**
 * The fallback when no summary can be written: leave out the oldest messages until the rest fits.
 * The context always keeps your latest message, and starts with one of yours, so a tool result is
 * never sent without the call it answers.
 */
export function dropOldest(context: ModelContext, limits: ModelLimits): { context: ModelContext; dropped: number } {
  const room = roomToSend(limits) * COMPACT_AT
  const messages = [...context.messages]
  while (messages.length > 1 && estimateTokens({ ...context, messages }) > room) {
    messages.shift()
    while (messages.length > 1 && messages[0]!.role !== 'user') messages.shift()
  }
  return { context: { ...context, messages }, dropped: context.messages.length - messages.length }
}
