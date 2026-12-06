import { messageText } from './message-parts'
import type { Message } from './types'

/**
 * What you can do to a message right now. Its buttons, the keys for a selected message (C, E, R,
 * P) and ⌘K all ask this, so they never disagree. Until branches exist, only your last message can
 * be edited and only the last reply rerun, and neither while a reply or a summary is running. Any
 * reply with text can be pasted back once it has stopped coming, but not one that failed.
 */
export function messageActions(
  messages: Message[],
  index: number,
  busy: boolean,
): { canEdit: boolean; canRegenerate: boolean; canPaste: boolean } {
  const message = messages[index]
  return {
    canEdit: !busy && message?.role === 'user' && index === messages.findLastIndex((m) => m.role === 'user'),
    canRegenerate: !busy && message?.role === 'assistant' && index === messages.length - 1,
    canPaste:
      message?.role === 'assistant' &&
      (message.status === 'complete' || message.status === 'stopped') &&
      messageText(message) !== '',
  }
}

/**
 * The message ⌥↑ (`step` -1) or ⌥↓ (1) selects after `selectedId`, or null to go back to the
 * composer. With none selected, or one that's gone, ⌥↑ starts at the last message. Summaries are
 * skipped, and ⌥↑ stops at the first message.
 */
export function stepSelection(messages: Message[], selectedId: string | null, step: 1 | -1): string | null {
  const ids = messages.filter((m) => m.role !== 'summary').map((m) => m.id)
  const found = selectedId ? ids.indexOf(selectedId) : -1
  const at = found === -1 ? ids.length : found
  return ids[Math.max(0, at + step)] ?? null
}
