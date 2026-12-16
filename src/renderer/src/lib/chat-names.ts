import { useStore } from './store'

/**
 * Every chat's title seen this session (12.30), so the inspector can still name a chat you've
 * deleted since, or a temporary one you've left: its requests are only this session's too.
 */
const seen = new Map<string, string>()
const remember = (chats: { id: string; title: string }[]): void => {
  for (const chat of chats) seen.set(chat.id, chat.title)
}
remember(useStore.getState().chats)
useStore.subscribe((state, before) => {
  if (state.chats !== before.chats) remember(state.chats)
})

/** What to call the chat `id`: its title, and whether it's gone from the list since. Null for none. */
export function useChatName(id: string | undefined): { title: string; deleted: boolean } | null {
  const title = useStore((s) => (id ? s.chats.find((c) => c.id === id)?.title : undefined))
  if (!id) return null
  if (title !== undefined) return { title, deleted: false }
  const was = seen.get(id)
  return was === undefined ? null : { title: was, deleted: true }
}
