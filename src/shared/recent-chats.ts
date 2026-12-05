import type { Chat } from './types'

/** Moves a chat to the front of a list of chat IDs, most recently opened first. */
export const touchRecent = (recent: string[], chatId: string): string[] => [
  chatId,
  ...recent.filter((id) => id !== chatId),
]

/**
 * The order ⌃Tab goes through chats: the ones you opened this session, latest first, then the
 * rest of the sidebar (newest first). Archived and deleted chats are left out.
 */
export function chatsByUse(chats: Chat[], recent: string[]): string[] {
  const listed = chats.filter((c) => !c.archivedAt).map((c) => c.id)
  const ids = new Set(listed)
  return [...new Set([...recent.filter((id) => ids.has(id)), ...listed])]
}

/**
 * The chat `step` places along `order` from the open one, wrapping round. From a chat that isn't
 * in the order (a new chat, or an archived one) the first step forward is the first chat. Null if
 * there's nowhere else to go.
 */
export function stepThrough(order: string[], currentChatId: string | null, step: 1 | -1): string | null {
  if (order.length === 0) return null
  const at = currentChatId ? order.indexOf(currentChatId) : -1
  const next = at === -1 ? (step === 1 ? 0 : order.length - 1) : (at + step + order.length) % order.length
  return order[next] === currentChatId ? null : order[next]!
}
