import { useMemo } from 'react'
import { chatWait, type ChatWait } from '@shared/waiting'
import { api, reportErrors } from './api'
import { useStore } from './store'

/** What the chat waits on (shared/waiting.ts), or null: worked out again only when the merges change. */
export function useChatWait(chatId: string | null | undefined): ChatWait | null {
  const merges = useStore((s) => s.merges)
  return useMemo(() => (chatId ? chatWait(chatId, merges) : null), [chatId, merges])
}

/** Stop waiting, from the row's menu and ⌘K: cancels what the chat waits on, as the merge card's Cancel does. */
export function stopChatWait(chatId: string): void {
  const wait = chatWait(chatId, useStore.getState().merges)
  for (const id of wait?.merges ?? []) reportErrors(api.merges.cancel(id))
}
