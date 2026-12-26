import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { textParts } from '@shared/message-parts'
import { SqliteChatStore } from './sqlite-chat-store'
import { UNDO_TEMPORARY_FOR, WithTemporaryChats } from './with-temporary-chats'

const model = { providerId: 'anthropic', modelId: 'claude-test' } as const

describe('WithTemporaryChats', () => {
  let path: string
  let saved: SqliteChatStore
  let temporary: SqliteChatStore
  let store: WithTemporaryChats

  beforeEach(() => {
    path = join(mkdtempSync(join(tmpdir(), 'pockagent-temp-')), 'chats.sqlite')
    saved = new SqliteChatStore(path)
    temporary = new SqliteChatStore(':memory:', Date.now, { temporary: true })
    store = new WithTemporaryChats(saved, temporary)
  })
  afterEach(() => {
    vi.useRealTimers()
    store.close()
  })

  /** Everything SQLite has written for the saved store: the file and its write-ahead log. */
  const onDisk = (): string =>
    [path, `${path}-wal`].map((p) => readFileSync(p, { encoding: 'latin1', flag: 'a+' })).join('')

  it('counts the saved chats listChats has, archived ones too, without temporary or deleted ones', async () => {
    const kept = await store.createChat(model)
    const archived = await store.createChat(model)
    await store.setArchived(archived.id, true)
    await store.deleteChat((await store.createChat(model)).id)
    await store.createChat(model, { temporary: true })
    expect(await store.countSavedChats()).toBe(2)
    expect(
      (await store.listChats())
        .filter((c) => !c.temporary)
        .map((c) => c.id)
        .sort(),
    ).toEqual([kept.id, archived.id].sort())
  })

  it('keeps a temporary chat in memory, never on disk', async () => {
    const chat = await store.createChat(model, { temporary: true })
    expect(chat.temporary).toBe(true)
    const message = await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('my secret plan') })
    await store.updateMessage(message.id, { parts: textParts('my secret plan, edited') })
    await store.addPin(chat.id, { name: 'Note', text: 'pinned secret', messageId: null })
    await store.updateChat(chat.id, { title: 'Secret title' })

    expect((await store.listMessages(chat.id)).map((m) => m.parts)).toEqual([textParts('my secret plan, edited')])
    // A picture made in it (14.6) stays in memory with it.
    const reply = await store.addMessage({ chatId: chat.id, role: 'assistant', parts: textParts('Drawn.') })
    const picture = new TextEncoder().encode('secret picture')
    await store.addAttachment(reply.id, { kind: 'image', name: 'p.png', mediaType: 'image/png', data: picture })
    expect((await store.listMessages(chat.id)).at(-1)!.attachments).toHaveLength(1)
    expect(await saved.listChats()).toEqual([])
    expect(onDisk()).not.toMatch(/secret/)
  })

  it('lists both kinds, newest first, but searches saved chats only', async () => {
    const kept = await store.createChat(model)
    await store.addMessage({ chatId: kept.id, role: 'user', parts: textParts('hello there') })
    const temp = await store.createChat(model, { temporary: true })
    await store.addMessage({ chatId: temp.id, role: 'user', parts: textParts('hello again') })

    expect((await store.listChats()).map((c) => [c.id, c.temporary])).toEqual([
      [temp.id, true],
      [kept.id, false],
    ])
    expect((await store.search('hello')).map((r) => r.chatId)).toEqual([kept.id])
    expect(await store.listSentTexts(10)).toEqual(['hello there'])
  })

  it('erases a temporary chat you left once Undo has had its time', async () => {
    vi.useFakeTimers()
    const chat = await store.createChat(model, { temporary: true })
    await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('hi') })

    await store.deleteChat(chat.id)
    await store.restoreChat(chat.id)
    vi.advanceTimersByTime(UNDO_TEMPORARY_FOR + 1)
    expect(await store.getChat(chat.id)).not.toBeNull()

    await store.deleteChat(chat.id)
    vi.advanceTimersByTime(UNDO_TEMPORARY_FOR + 1)
    expect(temporary.holds('chat', chat.id)).toBe(false)
    await expect(store.restoreChat(chat.id)).rejects.toThrow('That temporary chat is gone')
    expect(await store.getChat(chat.id)).toBeNull()
  })

  it('keeps a temporary chat for good, as it is, under the same ID', async () => {
    const chat = await store.createChat(model, { temporary: true })
    await store.addMessage({
      chatId: chat.id,
      role: 'user',
      parts: textParts('look at this'),
      attachments: [{ kind: 'text', name: 'notes.txt', mediaType: 'text/plain', data: new TextEncoder().encode('hi') }],
    })
    await store.addMessage({ chatId: chat.id, role: 'assistant', parts: textParts('looked') })
    await store.addPin(chat.id, { name: 'Note', text: 'pinned', messageId: null })

    await store.keepChat(chat.id)
    expect(temporary.holds('chat', chat.id)).toBe(false)
    const kept = await store.getChat(chat.id)
    expect(kept).toMatchObject({ id: chat.id, temporary: false })
    const messages = await store.listMessages(chat.id)
    expect(messages.map((m) => m.parts)).toEqual([textParts('look at this'), textParts('looked')])
    const attachment = messages[0]!.attachments[0]!
    expect(new TextDecoder().decode((await store.getAttachmentData(attachment.id))!.data)).toBe('hi')
    expect((await store.listPins(chat.id)).map((p) => p.text)).toEqual(['pinned'])
    expect((await store.search('look')).map((r) => r.chatId)).toEqual([chat.id])
    // Later changes go to disk.
    await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('more') })
    expect(saved.holds('chat', chat.id)).toBe(true)
  })

  it('lists a temporary chat’s bookmarks while it lasts, and keeps them with it (11.12)', async () => {
    const chat = await store.createChat(model, { temporary: true })
    const reply = await store.addMessage({ chatId: chat.id, role: 'assistant', parts: textParts('a good answer') })
    await store.setBookmark({ kind: 'message', id: reply.id }, true)
    expect((await store.listBookmarks()).map((b) => b.text)).toEqual(['a good answer'])
    await store.keepChat(chat.id)
    expect((await saved.listBookmarks()).map((b) => b.messageId)).toEqual([reply.id])
  })

  it('sends memory, prompts and usage to the saved store', async () => {
    const chat = await store.createChat(model, { temporary: true })
    await store.addMemory('likes tea')
    await store.logUsage({ at: 1, chatId: chat.id, kind: 'reply', model, usage: { inputTokens: 1, outputTokens: 1 } })
    expect((await saved.listMemories()).map((m) => m.text)).toEqual(['likes tea'])
    // Noted as a temporary chat's (11.5), so the dashboard doesn't call it deleted once it's gone.
    const kept = await store.createChat(model)
    await store.logUsage({ at: 2, chatId: kept.id, kind: 'reply', model, usage: { inputTokens: 1, outputTokens: 1 } })
    expect((await saved.listUsage(0)).map((e) => [e.chatId, e.temporary])).toEqual([
      [chat.id, true],
      [kept.id, undefined],
    ])
  })
})
