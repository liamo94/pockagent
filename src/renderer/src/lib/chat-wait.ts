import { useMemo } from 'react'
import { chatWait, type ChatWait } from '@shared/waiting'
import { api, reportErrors } from './api'
import { useStore } from './store'

/** What the chat waits on (shared/waiting.ts), or null: worked out again only when the merges change. */
export function useChatWait(chatId: string | null | undefined): ChatWait | null {
  const merges = useStore((s) => s.merges)
  const carryOns = useStore((s) => s.carryOns)
  return useMemo(() => (chatId ? chatWait(chatId, merges, carryOns) : null), [chatId, merges, carryOns])
}

/**
 * Stop waiting, from the row's menu and ⌘K: cancels what the row shows, the model's own wait or
 * else the merges, as the merge card's Cancel does.
 */
export function stopChatWait(chatId: string): void {
  const { merges, carryOns } = useStore.getState()
  const wait = chatWait(chatId, merges, carryOns)
  for (const id of wait?.merges ?? []) reportErrors(api.merges.cancel(id))
  if (wait?.carryOn) reportErrors(api.carryOns.cancel(wait.carryOn))
}
