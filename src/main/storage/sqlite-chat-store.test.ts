import { beforeEach, describe, expect, it } from 'vitest'
import { SqliteChatStore, toFtsQuery } from './sqlite-chat-store'

const model = { providerId: 'anthropic', modelId: 'claude-test' } as const

describe('SqliteChatStore', () => {
  let store: SqliteChatStore
  let clock: number

  beforeEach(() => {
    clock = 1000
    store = new SqliteChatStore(':memory:', () => ++clock)
  })

  it('creates chats with a pending title and lists newest first', async () => {
    const a = await store.createChat(model)
    const b = await store.createChat(model)
    expect(a.titleSource).toBe('pending')
    expect((await store.listChats()).map((c) => c.id)).toEqual([b.id, a.id])

    // A new message bumps its chat to the top.
    await store.addMessage({ chatId: a.id, role: 'user', content: 'hi' })
    expect((await store.listChats())[0]!.id).toBe(a.id)
  })

  it('keeps messages in order with their attachments', async () => {
    const chat = await store.createChat(model)
    await store.addMessage({
      chatId: chat.id,
      role: 'user',
      content: 'look',
      attachments: [{ kind: 'text', name: 'a.txt', mediaType: 'text/plain', data: new TextEncoder().encode('abc') }],
    })
    await store.addMessage({ chatId: chat.id, role: 'assistant', content: 'ok', model })

    const messages = await store.listMessages(chat.id)
    expect(messages.map((m) => m.content)).toEqual(['look', 'ok'])
    expect(messages[0]!.attachments).toMatchObject([{ name: 'a.txt', size: 3 }])
    expect(messages[1]!.model).toEqual(model)

    const data = await store.getAttachmentData(messages[0]!.attachments[0]!.id)
    expect(new TextDecoder().decode(data!.data)).toBe('abc')
  })

  it('deletes a message and everything after it', async () => {
    const chat = await store.createChat(model)
    await store.addMessage({ chatId: chat.id, role: 'user', content: 'one' })
    const second = await store.addMessage({ chatId: chat.id, role: 'assistant', content: 'two' })
    await store.addMessage({ chatId: chat.id, role: 'user', content: 'three' })

    await store.deleteMessagesFrom(chat.id, second.id)
    expect((await store.listMessages(chat.id)).map((m) => m.content)).toEqual(['one'])
  })

  it('soft-deletes chats', async () => {
    const chat = await store.createChat(model)
    await store.deleteChat(chat.id)
    expect(await store.listChats()).toEqual([])
    expect(await store.getChat(chat.id)).toBeNull()
  })

  it('searches titles and message text', async () => {
    const recipes = await store.createChat(model)
    await store.updateChat(recipes.id, { title: 'Pasta recipes', titleSource: 'user' })
    const code = await store.createChat(model)
    await store.addMessage({ chatId: code.id, role: 'user', content: 'How do I debounce a React input?' })

    expect((await store.search('pasta')).map((r) => r.chatId)).toEqual([recipes.id])
    const [hit] = await store.search('debou')
    expect(hit!.chatId).toBe(code.id)
    expect(hit!.snippet).toContain('[[debounce]]')
    expect(await store.search('  ')).toEqual([])
  })

  it('finds edited text and forgets the old text', async () => {
    const chat = await store.createChat(model)
    const message = await store.addMessage({
      chatId: chat.id,
      role: 'assistant',
      content: 'draft',
      status: 'streaming',
    })
    await store.updateMessage(message.id, { content: 'final answer', status: 'complete' })
    expect(await store.search('draft')).toEqual([])
    expect(await store.search('final')).toHaveLength(1)
  })

  it('marks interrupted replies as stopped', async () => {
    const chat = await store.createChat(model)
    await store.addMessage({ chatId: chat.id, role: 'assistant', content: 'half', status: 'streaming' })
    await store.recoverInterrupted()
    expect((await store.listMessages(chat.id))[0]!.status).toBe('stopped')
  })
})

describe('toFtsQuery', () => {
  it('quotes words and drops punctuation', () => {
    expect(toFtsQuery('foo ba')).toBe('"foo"* "ba"*')
    expect(toFtsQuery('"); DROP')).toBe('"DROP"*')
    expect(toFtsQuery('!!')).toBeNull()
  })
})
