import { byPockagent, fromPockagent, messageText } from './message-parts'
import type { Message } from './types'

/**
 * What you can do to a message right now. Its buttons, the keys for a selected message (C, E, R,
 * P) and ⌘K all ask this, so they never disagree. Any of your messages can be edited, which starts
 * a branch beside it, and any reply rerun, which keeps the old one as another version; neither
 * while a reply or a summary is running. Any reply with text can be pasted back once it has stopped coming, but not one that failed.
 */
export function messageActions(
  messages: Message[],
  index: number,
  busy: boolean,
): { canEdit: boolean; canRegenerate: boolean; canPaste: boolean } {
  const message = messages[index]
  // pockagent's message to fix conflicts (15.9), and its reply, belonged to a rebase that's over.
  const pockagents = byPockagent(message) || byPockagent(messages.find((m) => m.id === message?.parentId))
  return {
    // The carry-on after a switch (15.11) is pockagent's words too: its reply reruns as any.
    canEdit: !busy && message?.role === 'user' && !pockagents && !fromPockagent(message),
    canRegenerate: !busy && message?.role === 'assistant' && !pockagents,
    canPaste:
      message?.role === 'assistant' &&
      (message.status === 'complete' || message.status === 'stopped') &&
      messageText(message) !== '',
  }
}

/**
 * The reply ⌘K's Rerun with model writes again: the selected one, else the last. Not a failed one,
 * which Retry replaces.
 */
export function rerunTarget(messages: Message[], selectedId: string | null): Message | null {
  const rerunnable = (m: Message | undefined): m is Message =>
    m?.role === 'assistant' && m.status !== 'error' && !byPockagent(messages.find((p) => p.id === m.parentId))
  const selected = messages.find((m) => m.id === selectedId)
  if (rerunnable(selected)) return selected
  const last = messages.findLast((m) => m.role === 'assistant')
  return rerunnable(last) ? last : null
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
