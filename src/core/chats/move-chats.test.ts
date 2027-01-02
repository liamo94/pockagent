import { describe, expect, it } from 'vitest'
import { SqliteChatStore } from '../storage/sqlite-chat-store'
import { chatsOn, countOn, moveChats } from './move-chats'

describe('moveChats', () => {
  it("moves a key's chats, archived ones too, keeping each one's model (12.8)", async () => {
    const store = new SqliteChatStore(':memory:')
    const work = await store.createChat({ providerId: 'anthropic~work', modelId: 'claude-a' })
    const archived = await store.createChat({ providerId: 'anthropic~work', modelId: 'claude-b' })
    await store.setArchived(archived.id, true)
    const other = await store.createChat({ providerId: 'openai', modelId: 'gpt-x' })

    expect((await chatsOn(store, 'anthropic~work')).sort()).toEqual([work.id, archived.id].sort())
    expect(await moveChats(store, 'anthropic~work', 'anthropic')).toBe(2)
    expect((await store.getChat(work.id))?.model).toEqual({ providerId: 'anthropic', modelId: 'claude-a' })
    expect((await store.getChat(archived.id))?.model).toEqual({ providerId: 'anthropic', modelId: 'claude-b' })
    expect((await store.getChat(other.id))?.model.providerId).toBe('openai')
    expect(await chatsOn(store, 'anthropic~work')).toEqual([])
  })

  it('moves workers’ hidden chats with the rest, but counts only the chats you see', async () => {
    const store = new SqliteChatStore(':memory:')
    const chat = await store.createChat({ providerId: 'anthropic~work', modelId: 'claude-a' })
    const worker = await store.createChat(
      { providerId: 'anthropic~work', modelId: 'claude-b' },
      { startedFrom: chat.id, handOff: 'h1' },
    )
    expect(await countOn(store, 'anthropic~work')).toBe(1)
    expect(await moveChats(store, 'anthropic~work', 'anthropic')).toBe(1)
    expect((await store.getChat(worker.id))?.model.providerId).toBe('anthropic')
  })

  it("won't move chats to another provider, whose models have other ids", async () => {
    const store = new SqliteChatStore(':memory:')
    await store.createChat({ providerId: 'anthropic~work', modelId: 'claude-a' })
    await expect(moveChats(store, 'anthropic~work', 'openai')).rejects.toThrow()
    expect(await chatsOn(store, 'anthropic~work')).toHaveLength(1)
  })
})
