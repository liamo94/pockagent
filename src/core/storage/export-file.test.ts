import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { messageText, textParts } from '@shared/message-parts'
import { readExport, writeExport } from './export-file'
import { MIGRATIONS, SqliteChatStore } from './sqlite-chat-store'

const model = { providerId: 'anthropic', modelId: 'claude-test' } as const
const PNG = new Uint8Array([137, 80, 78, 71, 1, 2, 3])

/** The export of `store` as one zip's bytes. */
async function exported(store: SqliteChatStore): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  await writeExport(store, async (chunk) => void chunks.push(chunk))
  return new Uint8Array(Buffer.concat(chunks))
}

function importInto(store: SqliteChatStore, zip: Uint8Array) {
  const { rows, blob } = readExport(zip)
  const plan = store.planImport(rows)
  return { summary: plan.summary, undo: store.applyImport(plan, blob) }
}

/** A Mac's worth: chats with an image, a bookmark, a tag and a pin, a deleted chat, and the setup. */
async function source(): Promise<{ store: SqliteChatStore; chatId: string }> {
  const store = new SqliteChatStore(':memory:')
  const chat = await store.createChat(model)
  await store.updateChat(chat.id, { title: 'Tax' })
  await store.tagChats([chat.id], 'money', true)
  await store.setPinned(chat.id, true)
  const asked = await store.addMessage({
    chatId: chat.id,
    role: 'user',
    parts: textParts('What about receipts?'),
    attachments: [{ kind: 'image', name: 'receipt.png', mediaType: 'image/png', data: PNG }],
  })
  const reply = await store.addMessage({ chatId: chat.id, role: 'assistant', parts: textParts('Keep them.'), model })
  await store.setBookmark({ kind: 'message', id: reply.id }, true)
  await store.addPin(chat.id, { name: 'Rule', text: 'Five years', messageId: null })
  const old = await store.createChat(model)
  await store.updateChat(old.id, { title: 'Old trip' })
  await store.addMessage({ chatId: old.id, role: 'user', parts: textParts('Flights?') })
  await store.setArchived(old.id, true)
  const gone = await store.createChat(model)
  await store.updateChat(gone.id, { title: 'Deleted one' })
  await store.deleteChat(gone.id)
  const prompt = await store.createPrompt('Summarise')
  await store.addPromptAttachment(prompt.id, { kind: 'image', name: 'logo.png', mediaType: 'image/png', data: PNG })
  await store.createPersona('Accountant', 'You are careful with numbers.')
  await store.createProject('Taxes', '/Users/me/taxes')
  await store.addMemory('I live in Leeds')
  void asked
  return { store, chatId: chat.id }
}

describe('Export everything and import (11.4)', () => {
  it('brings chats and setup over as they were, and the deleted chat not at all', async () => {
    const { store: from, chatId } = await source()
    const to = new SqliteChatStore(':memory:')
    const { summary } = importInto(to, await exported(from))
    expect(summary).toEqual({ chats: 2, alreadyHere: 0, grown: 0, prompts: 1, personas: 1, projects: 1, memories: 1 })

    const chats = await to.listChats()
    expect(chats.map((c) => [c.title, c.archivedAt !== null, c.tags, c.pinned !== null])).toEqual(
      expect.arrayContaining([
        ['Tax', false, ['money'], true],
        ['Old trip', true, [], false],
      ]),
    )
    const messages = await to.listMessages(chatId)
    expect(messages.map((m) => [messageText(m), m.bookmarked ?? false])).toEqual([
      ['What about receipts?', false],
      ['Keep them.', true],
    ])
    const image = messages[0]!.attachments[0]!
    expect((await to.getAttachmentData(image.id))?.data).toEqual(PNG)
    expect((await to.listPins(chatId)).map((p) => p.text)).toEqual(['Five years'])
    // Search finds imported messages: the index fills itself.
    expect((await to.search('receipts')).map((r) => r.chatId)).toContain(chatId)
    const [prompt] = await to.listPrompts()
    expect(prompt?.attachments.map((a) => a.name)).toEqual(['logo.png'])
    expect((await to.listPersonas()).map((p) => p.name)).toEqual(['Accountant'])
    expect((await to.listMemories()).map((m) => m.text)).toEqual(['I live in Leeds'])
  })

  it('adds nothing the second time, and only the new messages of a chat that grew', async () => {
    const { store: from, chatId } = await source()
    const to = new SqliteChatStore(':memory:')
    importInto(to, await exported(from))
    expect(importInto(to, await exported(from)).summary).toMatchObject({
      chats: 0,
      alreadyHere: 2,
      grown: 0,
      memories: 0,
    })

    await from.addMessage({ chatId, role: 'user', parts: textParts('And invoices?') })
    await from.addMessage({ chatId, role: 'assistant', parts: textParts('Those too.'), model })
    const { summary, undo } = importInto(to, await exported(from))
    expect(summary).toMatchObject({ chats: 0, alreadyHere: 2, grown: 1 })
    // On screen: the branch goes on to the new messages.
    expect((await to.listMessages(chatId)).map(messageText)).toEqual([
      'What about receipts?',
      'Keep them.',
      'And invoices?',
      'Those too.',
    ])

    to.undoImport(undo)
    expect((await to.listMessages(chatId)).map(messageText)).toEqual(['What about receipts?', 'Keep them.'])
  })

  it('takes back what you sent since under an imported message, with Undo', async () => {
    const { store: from, chatId } = await source()
    const to = new SqliteChatStore(':memory:')
    importInto(to, await exported(from))
    await from.addMessage({ chatId, role: 'user', parts: textParts('And invoices?') })
    const { undo } = importInto(to, await exported(from))
    await to.addMessage({ chatId, role: 'assistant', parts: textParts('Those too.'), model })
    to.undoImport(undo)
    expect((await to.listMessages(chatId)).map(messageText)).toEqual(['What about receipts?', 'Keep them.'])
    // Not left hanging from nothing, out of sight.
    expect(to.exportRows([chatId]).messages).toHaveLength(2)
  })

  it('brings back a chat you deleted here, and Undo deletes it again', async () => {
    const { store: from, chatId } = await source()
    const to = new SqliteChatStore(':memory:')
    importInto(to, await exported(from))
    await to.deleteChat(chatId)
    const { summary, undo } = importInto(to, await exported(from))
    expect(summary).toMatchObject({ chats: 1, alreadyHere: 1, grown: 0 })
    expect((await to.listMessages(chatId)).map(messageText)).toEqual(['What about receipts?', 'Keep them.'])
    expect((await to.listMessages(chatId))[0]!.attachments).toHaveLength(1)

    to.undoImport(undo)
    expect((await to.listChats()).map((c) => c.id)).not.toContain(chatId)
    // Deleted as before, so its own Undo still works.
    await to.restoreChat(chatId)
    expect((await to.listMessages(chatId)).map(messageText)).toEqual(['What about receipts?', 'Keep them.'])
  })

  it('takes a whole import back with Undo', async () => {
    const { store: from } = await source()
    const to = new SqliteChatStore(':memory:')
    const mine = await to.createChat(model)
    await to.addMemory('Mine')
    const { undo } = importInto(to, await exported(from))
    to.undoImport(undo)
    expect((await to.listChats()).map((c) => c.id)).toEqual([mine.id])
    expect((await to.listMemories()).map((m) => m.text)).toEqual(['Mine'])
    expect(await to.listPrompts()).toEqual([])
    expect(await to.listPersonas()).toEqual([])
    expect(await to.listProjects()).toEqual([])
  })

  it('leaves out a project for a folder that has one, a memory you have, and pins after yours', async () => {
    const { store: from, chatId } = await source()
    const to = new SqliteChatStore(':memory:')
    const mine = await to.createChat(model)
    await to.setPinned(mine.id, true)
    await to.createProject('My taxes', '/Users/me/taxes')
    await to.addMemory('I live in Leeds')
    const { summary } = importInto(to, await exported(from))
    expect(summary).toMatchObject({ projects: 0, memories: 0 })
    const pinned = (await to.listChats()).filter((c) => c.pinned !== null).sort((a, b) => a.pinned! - b.pinned!)
    expect(pinned.map((c) => c.id)).toEqual([mine.id, chatId])
  })

  it('exports only the chats picked, without your setup (11.8)', async () => {
    const { store: from, chatId } = await source()
    const chunks: Uint8Array[] = []
    await writeExport(from, async (chunk) => void chunks.push(chunk), { chatIds: [chatId] })
    const { rows } = readExport(new Uint8Array(Buffer.concat(chunks)))
    expect(rows.chats.map((c) => c.title)).toEqual(['Tax'])
    expect(rows.messages).toHaveLength(2)
    expect(rows.attachments).toHaveLength(1)
    expect([rows.prompts, rows.personas, rows.projects, rows.memories].flat()).toEqual([])
  })

  it('takes a chat’s workers (hand_off) with it, but counts only the chats you see', async () => {
    const { store: from, chatId } = await source()
    await from.createChat(model, { startedFrom: chatId, handOff: 'h1' })
    const chunks: Uint8Array[] = []
    const count = await writeExport(from, async (chunk) => void chunks.push(chunk), { chatIds: [chatId] })
    expect(count).toBe(1)
    const zip = new Uint8Array(Buffer.concat(chunks))
    expect(readExport(zip).rows.chats).toHaveLength(2)
    const into = new SqliteChatStore(':memory:')
    expect(importInto(into, zip).summary.chats).toBe(1)
    expect((await into.listChats()).filter((c) => c.handOff)).toHaveLength(1)
    // The second time, it's already here: once, not twice.
    expect(importInto(into, zip).summary.alreadyHere).toBe(1)
  })

  it('says what’s wrong with a file that isn’t one it can read', () => {
    expect(() => readExport(strToU8('hello'))).toThrow('isn’t a zip')
    expect(() => readExport(zipSync({ 'notes.txt': strToU8('x') }))).toThrow('no pockagent.json')
    const newer = { format: 'pockagent-export', schema: MIGRATIONS.length + 1, exportedAt: 0, rows: {} }
    expect(() => readExport(zipSync({ 'pockagent.json': strToU8(JSON.stringify(newer)) }))).toThrow('newer pockagent')
  })

  it('reads an export from an older pockagent, its newer columns taking their defaults', async () => {
    const { store: from, chatId } = await source()
    const { rows, blob } = readExport(await exported(from))
    // As an export before bookmarks (11.12) and tags (11.2) had columns.
    const without = (list: Record<string, unknown>[], column: string) =>
      list.map((row) => Object.fromEntries(Object.entries(row).filter(([c]) => c !== column)))
    const older = { ...rows, chats: without(rows.chats, 'tags'), messages: without(rows.messages, 'bookmarked_at') }
    const to = new SqliteChatStore(':memory:')
    to.applyImport(to.planImport(older), blob)
    expect((await to.getChat(chatId))?.tags).toEqual([])
    expect((await to.listMessages(chatId)).some((m) => m.bookmarked)).toBe(false)
  })
})
