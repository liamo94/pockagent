import { providerKind } from '@shared/accounts'
import type { ProviderId } from '@shared/types'
import type { ChatStore } from '../storage/chat-store'

/**
 * Moving a removed key's chats to another key of the same provider (12.8). Each keeps its model,
 * now on the other key, so it can carry on; archived chats move too. Their next message starts
 * cold: a prompt cache belongs to the account that made it.
 */

/** The chats on a key or login, archived ones too. */
export async function chatsOn(store: ChatStore, providerId: ProviderId): Promise<string[]> {
  return (await store.listChats()).filter((c) => c.model.providerId === providerId).map((c) => c.id)
}

/** Puts every chat on `from` onto `to`, each on the same model. Resolves to how many moved. */
export async function moveChats(store: ChatStore, from: ProviderId, to: ProviderId): Promise<number> {
  // Only between keys of one provider: another's model ids wouldn't name a model there.
  if (from === to || providerKind(from) !== providerKind(to)) throw new Error(`Can’t move chats from ${from} to ${to}.`)
  const ids = await chatsOn(store, from)
  for (const id of ids) {
    const chat = await store.getChat(id)
    if (chat) await store.updateChat(id, { model: { providerId: to, modelId: chat.model.modelId } })
  }
  return ids.length
}
