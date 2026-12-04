import { messageText } from './message-parts'
import type { Message } from './types'

/**
 * Where a chat stands with compaction. Main uses this to compact, and the UI to dim what the model
 * no longer sees and to offer Compact only when it would do something. See
 * docs/concepts/compaction.md.
 */

/** The latest summary that finished, which stands in for every message before it. -1 if none. */
export function latestSummary(messages: Message[]): number {
  return messages.findLastIndex((m) => m.role === 'summary' && m.status === 'complete' && messageText(m))
}

/**
 * The messages Compact would summarise, as indexes: from just after the latest summary up to, but
 * not including, your latest message. Null when there's nothing there.
 */
export function compactionRange(messages: Message[]): { from: number; to: number } | null {
  const to = messages.findLastIndex((m) => m.role === 'user')
  if (to < 0) return null
  const from = latestSummary(messages.slice(0, to)) + 1
  return messages.slice(from, to).some((m) => m.role !== 'summary') ? { from, to } : null
}

export const canCompact = (messages: Message[]): boolean => compactionRange(messages) !== null
