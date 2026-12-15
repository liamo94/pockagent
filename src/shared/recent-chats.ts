import type { Chat } from './types'

/** In the chat list: not archived, and not a temporary chat (7.2), which no list shows. */
export const isListed = (chat: Chat): boolean => !chat.archivedAt && !chat.temporary

/** The pinned chats in the chat list (11.1), in their order. */
export const pinnedChats = (chats: Chat[]): Chat[] =>
  chats.filter((c) => isListed(c) && c.pinned !== null).sort((a, b) => a.pinned! - b.pinned!)

/**
 * The chat list in the sidebar's order: pinned chats first, then the rest in the order `chats`
 * has them (newest first, as the store lists them).
 */
export const sidebarOrder = (chats: Chat[]): Chat[] => [
  ...pinnedChats(chats),
  ...chats.filter((c) => isListed(c) && c.pinned === null),
]

/**
 * The chat one down (`step` 1) or up (-1) the sidebar from the open one (11.6), stopping at either
 * end rather than wrapping round. From a chat that isn't in the list (a new chat, or an archived
 * one) going down starts at the top, and going up goes nowhere: a new chat sits above the list.
 */
export function stepDown(order: string[], currentChatId: string | null, step: 1 | -1): string | null {
  const at = currentChatId ? order.indexOf(currentChatId) : -1
  if (at === -1) return step === 1 ? (order[0] ?? null) : null
  return order[at + step] ?? null
}

/**
 * The pinned chats' order after moving `id` to just before `target`, or just after with `after`
 * (a drag in the sidebar, 11.1). Unchanged if either isn't in `ids`.
 */
export function movePinned(ids: string[], id: string, target: string, after: boolean): string[] {
  if (!ids.includes(id) || !ids.includes(target) || id === target) return ids
  const rest = ids.filter((x) => x !== id)
  const at = rest.indexOf(target) + (after ? 1 : 0)
  return [...rest.slice(0, at), id, ...rest.slice(at)]
}

/** Where a dragged chat is over in the sidebar (12.14): a pinned row's top or bottom half, the Pinned section's start (its heading, or the drop area when nothing is pinned) or end, or the list below. */
export type PinTarget = { id: string; after: boolean } | 'start' | 'end' | 'list'

/** What dropping a chat does: reorder Pinned, pin it into Pinned in this order, or unpin it. */
export type PinDrop = { type: 'order'; ids: string[] } | { type: 'pin'; ids: string[] } | { type: 'unpin' }

/**
 * What dropping chat `id` on `target` does (12.14), given the pinned chats' order. A chat dropped
 * into Pinned is pinned where it lands; a pinned one dropped on the list below is unpinned. Null
 * when nothing would change: a chat that isn't pinned dropped on the list, or a pinned one
 * dropped where it already is.
 */
export function pinDrop(pinned: string[], id: string, target: PinTarget): PinDrop | null {
  const isPinned = pinned.includes(id)
  if (target === 'list') return isPinned ? { type: 'unpin' } : null
  const ids = isPinned ? pinned : [...pinned, id]
  const [over, after] =
    target === 'start' ? [ids[0], false] : target === 'end' ? [ids.at(-1), true] : [target.id, target.after]
  const next = over ? movePinned(ids, id, over, after) : ids
  if (!isPinned) return { type: 'pin', ids: next }
  return next.some((x, i) => x !== pinned[i]) ? { type: 'order', ids: next } : null
}

/** Moves a chat to the front of a list of chat IDs, most recently opened first. */
export const touchRecent = (recent: string[], chatId: string): string[] => [
  chatId,
  ...recent.filter((id) => id !== chatId),
]

/**
 * The order ⌃Tab goes through chats: the ones you opened this session, latest first, then the
 * rest of the sidebar, in its order (pinned first). Archived, deleted and temporary chats are left out.
 */
export function chatsByUse(chats: Chat[], recent: string[]): string[] {
  const listed = sidebarOrder(chats).map((c) => c.id)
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

/**
 * A ⌃Tab in progress: the order it goes through, and the recent list from before it started. Only
 * the chat you stop on counts as opened, so the order holds still until you let go.
 */
export interface ChatCycle {
  order: string[]
  recent: string[]
}

/** One ⌃Tab (`step` 1) or ⌃⇧Tab (-1): the chat to open, and the cycle to keep. Null if there's nowhere to go. */
export function stepChatCycle(
  cycle: ChatCycle | null,
  chats: Chat[],
  recent: string[],
  currentChatId: string | null,
  step: 1 | -1,
): { cycle: ChatCycle; chatId: string } | null {
  const active = cycle ?? { order: chatsByUse(chats, recent), recent }
  const chatId = stepThrough(active.order, currentChatId, step)
  return chatId ? { cycle: active, chatId } : null
}

/** Letting go of ⌃: the recent list, with only the chat you stopped on moved to the front. */
export const finishChatCycle = (cycle: ChatCycle, currentChatId: string | null): string[] =>
  currentChatId ? touchRecent(cycle.recent, currentChatId) : cycle.recent

/**
 * Which of the chats loaded in the UI keep their messages in memory: the last `limit` you opened
 * besides the open one, and any it still needs (a reply streaming, a message queued, the answer
 * view's chat). The rest are fetched again if you open them; that's quick.
 */
export function chatsToKeep(
  loaded: string[],
  recent: string[],
  needed: (string | null | undefined)[],
  limit = 5,
): string[] {
  const keep = new Set([...recent.slice(0, limit + 1), ...needed])
  return loaded.filter((id) => keep.has(id))
}
