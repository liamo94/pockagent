import Database from 'better-sqlite3-multiple-ciphers'
import { mkdtempSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { messageText, textParts } from '@shared/message-parts'
import { parseSearch, type SearchFilters } from '@shared/search-filters'
import type { MessagePart, SearchResult } from '@shared/types'
import { KEEP_DELETED_FOR } from './chat-store'
import { INDEXES, MIGRATIONS, SqliteChatStore, toFtsQuery, WAL_SIZE_LIMIT } from './sqlite-chat-store'
import { promptFiles } from './prompt-files'

const model = { providerId: 'anthropic', modelId: 'claude-test' } as const

/** The database underneath, to check what's really left on disk. */
const rawDb = (store: SqliteChatStore): Database.Database => (store as unknown as { db: Database.Database }).db

describe('SqliteChatStore', () => {
  let store: SqliteChatStore
  let clock: number

  beforeEach(() => {
    clock = 1000
    store = new SqliteChatStore(':memory:', () => ++clock)
  })

  it('keeps every call’s usage, even after its chat is deleted for good', async () => {
    const chat = await store.createChat(model)
    const usage = { inputTokens: 900, outputTokens: 100, price: { input: 3, output: 15 } }
    await store.logUsage({ at: 10, chatId: chat.id, kind: 'reply', model, usage })
    await store.logUsage({ at: 20, chatId: chat.id, kind: 'title', model, usage: { inputTokens: 50, outputTokens: 5 } })
    expect((await store.listUsage(15)).map((e) => e.kind)).toEqual(['title'])

    await store.deleteChat(chat.id)
    clock += KEEP_DELETED_FOR + 1
    await store.purgeDeleted()
    expect(await store.listUsage(0)).toEqual([
      { at: 10, chatId: chat.id, kind: 'reply', model, usage },
      { at: 20, chatId: chat.id, kind: 'title', model, usage: { inputTokens: 50, outputTokens: 5 } },
    ])
  })

  it("lets Claude Code work in a new chat's folder unless told not to (9.12)", async () => {
    expect((await store.createChat(model)).worksInFolder).toBe(true)
    expect((await store.createChat(model, { worksInFolder: false })).worksInFolder).toBe(false)
    // Its mode at work: the default until picked, and kept.
    const chat = await store.createChat(model, { harnessMode: 'plan' })
    expect(chat.harnessMode).toBe('plan')
    expect((await store.updateChat(chat.id, { harnessMode: null })).harnessMode).toBeNull()
    expect((await store.createChat(model)).harnessMode).toBeNull()
  })

  it('keeps the chat a chat was started from (start_chat), or none', async () => {
    const from = await store.createChat(model)
    const started = await store.createChat(model, { task: true, startedFrom: from.id })
    expect((await store.getChat(started.id))?.startedFrom).toBe(from.id)
    // Still there once that chat is deleted: the new one says so.
    await store.deleteChat(from.id)
    expect((await store.getChat(started.id))?.startedFrom).toBe(from.id)
    expect((await store.createChat(model)).startedFrom).toBeNull()
  })

  it('marks a chat where a reply changed files, and finds it with has:changes (12.19)', async () => {
    const plain = await store.createChat(model)
    const coding = await store.createChat(model)
    await store.addMessage({ chatId: plain.id, role: 'assistant', parts: textParts('Hi') })
    const reply = await store.addMessage({ chatId: coding.id, role: 'assistant', parts: textParts('Working…') })
    expect((await store.getChat(coding.id))?.changedFiles).toBe(false)
    const changes = { type: 'changes' as const, snapshot: { id: 's', folder: '/tmp' }, files: [] }
    await store.updateMessage(reply.id, { parts: [...textParts('Done.'), changes] as never })
    const listed = await store.listChats()
    expect(listed.find((c) => c.id === coding.id)?.changedFiles).toBe(true)
    expect(listed.find((c) => c.id === plain.id)?.changedFiles).toBe(false)
    expect((await store.search('has:changes')).map((r) => r.chatId)).toEqual([coding.id])
  })

  it('creates chats with a pending title and lists newest first', async () => {
    const a = await store.createChat(model)
    const b = await store.createChat(model)
    expect(a.titleSource).toBe('pending')
    expect((await store.listChats()).map((c) => c.id)).toEqual([b.id, a.id])

    // A new message bumps its chat to the top.
    await store.addMessage({ chatId: a.id, role: 'user', parts: textParts('hi') })
    expect((await store.listChats())[0]!.id).toBe(a.id)
  })

  it('reports each write with the chat it touched', async () => {
    const changed: string[] = []
    const stop = store.onChange((chatId) => changed.push(chatId))
    const chat = await store.createChat(model)
    await store.updateChat(chat.id, { title: 'Renamed' })
    const message = await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('hi') })
    await store.updateMessage(message.id, { parts: textParts('hello') })
    await store.deleteMessagesFrom(chat.id, message.id)
    await store.setArchived(chat.id, true)
    await store.deleteChat(chat.id)
    await store.restoreChat(chat.id)
    expect(changed).toEqual(Array(8).fill(chat.id))

    // Reading doesn't count, and a stopped listener hears nothing more.
    await store.listMessages(chat.id)
    stop()
    await store.updateChat(chat.id, { title: 'Again' })
    expect(changed).toHaveLength(8)
  })

  it('keeps a chat’s place when it is renamed or restored', async () => {
    const older = await store.createChat(model)
    await store.addMessage({ chatId: older.id, role: 'user', parts: textParts('first') })
    const newer = await store.createChat(model)
    await store.addMessage({ chatId: newer.id, role: 'user', parts: textParts('second') })

    await store.updateChat(older.id, { title: 'Renamed', titleSource: 'user' })
    await store.deleteChat(older.id)
    await store.restoreChat(older.id)

    const chats = await store.listChats()
    expect(chats.map((c) => c.id)).toEqual([newer.id, older.id])
    // updated_at still moves, for sync.
    expect(chats[1]!.updatedAt).toBeGreaterThan(chats[0]!.updatedAt)
    expect((await store.search('renamed'))[0]!.lastActiveAt).toBe(chats[1]!.lastActiveAt)
  })

  it('keeps a chat’s thinking level, and a reply’s level asked and sent', async () => {
    const chat = await store.createChat(model)
    expect(chat.reasoning).toBe('provider-default')
    expect((await store.createChat(model, { reasoning: 'high' })).reasoning).toBe('high')
    await store.updateChat(chat.id, { reasoning: 'max' })
    await store.updateChat(chat.id, { title: 'Renamed' })
    expect((await store.getChat(chat.id))!.reasoning).toBe('max')

    const reply = await store.addMessage({ chatId: chat.id, role: 'assistant', parts: [] })
    expect(reply.reasoning).toBeNull()
    const updated = await store.updateMessage(reply.id, { reasoning: { asked: 'max', sent: 'high' } })
    expect(updated.reasoning).toEqual({ asked: 'max', sent: 'high' })
    // Other changes leave it alone.
    expect((await store.updateMessage(reply.id, { status: 'complete' })).reasoning).toEqual({
      asked: 'max',
      sent: 'high',
    })
  })

  it('shows one branch at a time, counting versions past a summary, and deletes only below a message', async () => {
    const chat = await store.createChat(model)
    const say = (role: 'user' | 'assistant', text: string, parentId?: string | null) =>
      store.addMessage({ chatId: chat.id, role, parts: [{ type: 'text', text }], parentId })
    const texts = async () => (await store.listMessages(chat.id)).map((m) => messageText(m))
    await say('user', 'Q1')
    await say('assistant', 'A1')
    const q2 = await say('user', 'Q2')
    await say('assistant', 'A2')
    // Compaction puts a summary before Q2; an edit of Q2 is still its sibling.
    await store.addMessage({ chatId: chat.id, role: 'summary', parts: [{ type: 'text', text: 'S' }], before: q2.id })
    const edit = await say('user', 'Q2 again', q2.parentId)
    expect(await texts()).toEqual(['Q1', 'A1', 'Q2 again'])
    expect((await store.listMessages(chat.id)).at(-1)!.branch).toEqual({ at: 2, of: 2 })
    expect(await store.siblingsOf(q2.id)).toEqual([q2.id, edit.id])

    await store.showBranch(chat.id, q2.id)
    expect(await texts()).toEqual(['Q1', 'A1', 'S', 'Q2', 'A2'])
    expect((await store.listMessages(chat.id))[3]!.branch).toEqual({ at: 1, of: 2 })

    // Deleting from Q2 leaves the edit's branch, and the chat ends where Q2 began.
    await store.deleteMessagesFrom(chat.id, q2.id)
    expect(await texts()).toEqual(['Q1', 'A1', 'S'])
    await store.showBranch(chat.id, edit.id)
    expect(await texts()).toEqual(['Q1', 'A1', 'Q2 again'])
    expect((await store.listMessages(chat.id)).at(-1)!.branch).toBeNull()
  })

  it('deletes a version with its branch, shows the one before it, and puts it back for Undo', async () => {
    const chat = await store.createChat(model)
    const say = (role: 'user' | 'assistant', text: string, parentId?: string | null) =>
      store.addMessage({ chatId: chat.id, role, parts: [{ type: 'text', text }], parentId })
    const texts = async () => (await store.listMessages(chat.id)).map((m) => messageText(m))
    const q = await say('user', 'Q')
    const a1 = await say('assistant', 'A1')
    const a2 = await say('assistant', 'A2', q.id)
    // A message as a write returns it (and an event carries it) counts its versions too.
    expect(a2.branch).toEqual({ at: 2, of: 2 })
    await say('user', 'Q again')
    await say('assistant', 'A3')
    expect(await texts()).toEqual(['Q', 'A2', 'Q again', 'A3'])

    const deleted = await store.deleteVersion(chat.id, a2.id)
    expect(deleted.messageIds).toHaveLength(3)
    expect(await texts()).toEqual(['Q', 'A1'])
    expect((await store.listMessages(chat.id)).at(-1)!.branch).toBeNull()

    await store.restoreVersion(chat.id, deleted)
    expect(await texts()).toEqual(['Q', 'A2', 'Q again', 'A3'])
    expect((await store.listMessages(chat.id))[1]!.branch).toEqual({ at: 2, of: 2 })

    // The first version shows the next one instead, and a message with no other version can't go.
    await store.deleteVersion(chat.id, a1.id)
    expect(await texts()).toEqual(['Q', 'A2', 'Q again', 'A3'])
    await expect(store.deleteVersion(chat.id, a2.id)).rejects.toThrow('no other version')
  })

  it('counts only what’s still there below a deleted version', async () => {
    const chat = await store.createChat(model)
    const say = (role: 'user' | 'assistant', text: string, parentId?: string | null) =>
      store.addMessage({ chatId: chat.id, role, parts: [{ type: 'text', text }], parentId })
    const q = await say('user', 'Q')
    // A failed reply Retry replaced: deleted already.
    const failed = await say('assistant', 'A1')
    await store.deleteMessagesFrom(chat.id, failed.id)
    const a2 = await say('assistant', 'A2')
    await say('user', 'Q edited', null)
    const deleted = await store.deleteVersion(chat.id, q.id)
    expect(deleted.messageIds).toEqual([q.id, a2.id])
  })

  it('keeps your memory, and whether each chat uses it', async () => {
    const pnpm = await store.addMemory('I use pnpm.')
    await store.addMemory('British spelling.')
    await store.updateMemory(pnpm.id, 'I use pnpm, not npm.')
    expect((await store.listMemories()).map((m) => m.text)).toEqual(['I use pnpm, not npm.', 'British spelling.'])
    await store.deleteMemory(pnpm.id)
    expect((await store.listMemories()).map((m) => m.text)).toEqual(['British spelling.'])

    const chat = await store.createChat(model)
    expect(chat.usesMemory).toBe(true)
    await store.updateChat(chat.id, { usesMemory: false })
    await store.updateChat(chat.id, { title: 'Renamed' })
    expect((await store.getChat(chat.id))!.usesMemory).toBe(false)
  })

  it('keeps what’s pinned to each chat, oldest first', async () => {
    const chat = await store.createChat(model)
    const other = await store.createChat(model)
    const spec = await store.addPin(chat.id, { name: 'Spec', text: 'Build it.', messageId: 'm1' })
    await store.addPin(chat.id, { name: 'Note', text: 'Be brief.', messageId: null })
    await store.addPin(other.id, { name: 'Elsewhere', text: 'x', messageId: null })
    expect((await store.listPins(chat.id)).map((p) => p.name)).toEqual(['Spec', 'Note'])

    expect(await store.updatePin(spec.id, { text: 'Build it well.' })).toMatchObject({
      name: 'Spec',
      text: 'Build it well.',
      messageId: 'm1',
    })
    expect((await store.deletePin(spec.id)).chatId).toBe(chat.id)
    expect((await store.listPins(chat.id)).map((p) => p.name)).toEqual(['Note'])
    await expect(store.updatePin(spec.id, { name: 'Back' })).rejects.toThrow('no longer exists')
  })

  it('keeps personas by name, and a chat’s persona until it’s changed', async () => {
    const editor = await store.createPersona('Editor', '')
    await store.createPersona('analyst', 'You analyse.')
    await store.updatePersona(editor.id, { systemPrompt: 'You edit.', model, reasoning: 'high' })
    expect((await store.listPersonas()).map((p) => [p.name, p.systemPrompt, p.reasoning])).toEqual([
      ['analyst', 'You analyse.', null],
      ['Editor', 'You edit.', 'high'],
    ])
    // Null keeps the chat's model or level.
    await store.updatePersona(editor.id, { model: null, reasoning: null })
    expect((await store.listPersonas())[1]).toMatchObject({ model: null, reasoning: null })

    const chat = await store.createChat(model, { systemPrompt: 'You edit.', personaId: editor.id })
    expect(chat.personaId).toBe(editor.id)
    await store.updateChat(chat.id, { title: 'Renamed' })
    expect((await store.getChat(chat.id))!.personaId).toBe(editor.id)
    await store.updateChat(chat.id, { personaId: null })
    expect((await store.getChat(chat.id))!.personaId).toBeNull()

    await store.deletePersona(editor.id)
    expect((await store.listPersonas()).map((p) => p.name)).toEqual(['analyst'])
    await expect(store.updatePersona(editor.id, { name: 'Back' })).rejects.toThrow('no longer exists')
  })

  it('keeps clipboard history newest first, once each, the newest few from a week (10.3)', async () => {
    const text = (t: string) => ({ signature: t, kind: 'text' as const, text: t, preview: t, size: t.length })
    const keep = { count: 3, since: 0 }
    for (const t of ['a', 'b', 'c']) await store.addClipboardEntry(text(t), keep)
    expect((await store.listClipboardEntries(0)).map((e) => e.preview)).toEqual(['c', 'b', 'a'])
    // Copied again, it moves to the top rather than going in twice.
    await store.addClipboardEntry(text('a'), keep)
    expect((await store.listClipboardEntries(0)).map((e) => e.preview)).toEqual(['a', 'c', 'b'])
    // Past the count, the oldest go; past the age, so do older ones.
    await store.addClipboardEntry(text('d'), keep)
    expect((await store.listClipboardEntries(0)).map((e) => e.preview)).toEqual(['d', 'a', 'c'])
    const [latest] = await store.listClipboardEntries(0)
    await store.addClipboardEntry(text('e'), { count: 10, since: latest!.at })
    expect((await store.listClipboardEntries(0)).map((e) => e.preview)).toEqual(['e', 'd'])
    // An image keeps its bytes, which the list leaves out.
    await store.addClipboardEntry(
      { signature: 'png', kind: 'image', image: new Uint8Array([1, 2]), preview: '1×1', size: 2 },
      { count: 10, since: 0 },
    )
    const [image] = await store.listClipboardEntries(0)
    expect(image).toMatchObject({ kind: 'image', preview: '1×1', size: 2 })
    expect(await store.getClipboardEntry(image!.id)).toEqual({
      kind: 'image',
      text: null,
      image: new Uint8Array([1, 2]),
    })
    // Pruned without adding anything: the newest one stays.
    await store.pruneClipboardHistory({ count: 1, since: 0 })
    expect((await store.listClipboardEntries(0)).map((e) => e.preview)).toEqual(['1×1'])
    await store.clearClipboardHistory()
    expect(await store.listClipboardEntries(0)).toEqual([])
  })

  it('keeps the apps a persona is for, each app one persona’s at most (10.2)', async () => {
    const reviewer = await store.createPersona('Reviewer', '')
    const editor = await store.createPersona('Editor', '')
    const xcode = { bundleId: 'com.apple.dt.Xcode', name: 'Xcode' }
    const notes = { bundleId: 'com.apple.Notes', name: 'Notes' }
    await store.updatePersona(reviewer.id, { apps: [xcode, notes] })
    expect((await store.listPersonas()).find((p) => p.id === reviewer.id)!.apps).toEqual([xcode, notes])
    // Given to the editor, Notes leaves the reviewer; Xcode stays.
    await store.updatePersona(editor.id, { apps: [notes] })
    const after = await store.listPersonas()
    expect(after.find((p) => p.id === reviewer.id)!.apps).toEqual([xcode])
    expect(after.find((p) => p.id === editor.id)!.apps).toEqual([notes])
    // A change that doesn't name apps keeps them.
    await store.updatePersona(editor.id, { name: 'Writer' })
    expect((await store.listPersonas()).find((p) => p.id === editor.id)!.apps).toEqual([notes])
    await store.updatePersona(editor.id, { apps: [] })
    expect((await store.listPersonas()).find((p) => p.id === editor.id)!.apps).toEqual([])
  })

  it('keeps how a project’s chats get their own worktrees (15.1)', async () => {
    const made = await store.createProject('pockagent', '/u/dev/pockagent')
    const worktrees = { own: true, setup: 'pnpm install --frozen-lockfile', copy: ['.env'] }
    await store.updateProject(made.id, { worktrees })
    expect((await store.listProjects())[0]!.worktrees).toEqual(worktrees)
    // Another change keeps them.
    await store.updateProject(made.id, { instructions: 'Use pnpm.' })
    expect((await store.listProjects())[0]!.worktrees).toEqual(worktrees)
  })

  it('keeps projects by name, with their notes and what new chats start with (8.6)', async () => {
    const app = await store.createProject('pockagent', '/u/dev/pockagent', true)
    await store.createProject('Accounts', '/u/docs/accounts')
    expect(app).toMatchObject({
      instructions: '',
      notes: [],
      agentFiles: true,
      knowledge: null,
      worktrees: { own: false, setup: '', copy: [] },
      model: null,
      personaId: null,
    })
    const notes = [{ id: 'n1', name: 'Style', text: 'British spelling.' }]
    await store.updateProject(app.id, { instructions: 'Use pnpm.', notes, model, reasoning: 'high' })
    expect((await store.listProjects()).map((p) => [p.name, p.instructions, p.notes, p.reasoning])).toEqual([
      ['Accounts', '', [], null],
      ['pockagent', 'Use pnpm.', notes, 'high'],
    ])
    expect((await store.listProjects())[1]!.model).toEqual(model)
    await store.updateProject(app.id, { model: null, agentFiles: false, knowledge: '/u/notes' })
    expect((await store.listProjects())[1]).toMatchObject({
      model: null,
      agentFiles: false,
      knowledge: '/u/notes',
      instructions: 'Use pnpm.',
    })
    await store.deleteProject(app.id)
    expect((await store.listProjects()).map((p) => p.name)).toEqual(['Accounts'])
    await expect(store.updateProject(app.id, { name: 'Back' })).rejects.toThrow('no longer exists')
  })

  it('keeps a chat’s own system prompt, and null to use your custom instructions', async () => {
    const chat = await store.createChat(model)
    expect(chat.systemPrompt).toBeNull()
    expect((await store.createChat(model, { systemPrompt: 'Answer in French.' })).systemPrompt).toBe(
      'Answer in French.',
    )

    await store.updateChat(chat.id, { systemPrompt: '' })
    expect((await store.getChat(chat.id))!.systemPrompt).toBe('')
    // Other changes leave it alone, and null goes back to your custom instructions.
    await store.updateChat(chat.id, { title: 'Renamed' })
    expect((await store.getChat(chat.id))!.systemPrompt).toBe('')
    await store.updateChat(chat.id, { systemPrompt: null })
    expect((await store.getChat(chat.id))!.systemPrompt).toBeNull()
  })

  it('archives a chat and brings it back', async () => {
    const chat = await store.createChat(model)
    await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('old idea') })
    const { lastActiveAt } = (await store.getChat(chat.id))!

    await store.setArchived(chat.id, true)
    const archived = (await store.getChat(chat.id))!
    expect(archived.archivedAt).not.toBeNull()
    expect(archived.lastActiveAt).toBe(lastActiveAt)
    // Still listed (the UI needs it to open one from search) and still found.
    expect((await store.listChats()).map((c) => c.id)).toEqual([chat.id])
    expect((await store.search('idea')).map((r) => r.chatId)).toEqual([chat.id])

    await store.setArchived(chat.id, false)
    expect((await store.getChat(chat.id))!.archivedAt).toBeNull()
  })

  it('archives and unarchives several chats at once (11.13)', async () => {
    const [a, b, c] = [await store.createChat(model), await store.createChat(model), await store.createChat(model)]
    await store.setArchivedMany([a.id, b.id], true)
    const archived = async (): Promise<string[]> =>
      (await store.listChats()).filter((x) => x.archivedAt !== null).map((x) => x.id)
    expect((await archived()).sort()).toEqual([a.id, b.id].sort())
    await store.setArchivedMany([a.id, b.id], false)
    expect(await archived()).toEqual([])
    expect((await store.getChat(c.id))!.archivedAt).toBeNull()
    // Coming back is noted, so archiving by itself counts from then; c was never archived.
    expect((await store.getChat(a.id))!.unarchivedAt).toEqual(expect.any(Number))
    expect((await store.getChat(c.id))!.unarchivedAt).toBeNull()
  })

  it('snoozes chats, brings them back at the top, and leaves them where they were on Undo', async () => {
    const a = await store.createChat(model)
    await store.addMessage({ chatId: a.id, role: 'user', parts: textParts('first') })
    const b = await store.createChat(model)
    await store.addMessage({ chatId: b.id, role: 'user', parts: textParts('second') })
    const order = async (): Promise<string[]> => (await store.listChats()).map((c) => c.id)
    expect(await order()).toEqual([b.id, a.id])

    await store.setSnoozed([a.id], 50_000)
    expect((await store.getChat(a.id))!.snoozedUntil).toBe(50_000)
    expect(await store.snoozedChats()).toEqual([{ id: a.id, until: 50_000 }])
    // Back: not snoozed, and at the top, as if something had just happened in it.
    await store.setSnoozed([a.id], null)
    expect((await store.getChat(a.id))!.snoozedUntil).toBeNull()
    expect(await store.snoozedChats()).toEqual([])
    expect(await order()).toEqual([a.id, b.id])

    // Undo of a snooze (top false) leaves b where it was: below a.
    await store.setSnoozed([b.id], 60_000)
    await store.setSnoozed([b.id], null, false)
    expect((await store.getChat(b.id))!.snoozedUntil).toBeNull()
    expect(await order()).toEqual([a.id, b.id])
  })

  it('takes a snoozed chat out of Done, and marking it done hides its snooze till it’s not done', async () => {
    const chat = await store.createChat(model)
    await store.setArchived(chat.id, true)
    await store.setSnoozed([chat.id], 50_000)
    expect(await store.getChat(chat.id)).toMatchObject({ archivedAt: null, snoozedUntil: 50_000 })
    await store.setArchived(chat.id, true)
    expect((await store.getChat(chat.id))!.snoozedUntil).toBeNull()
    expect(await store.snoozedChats()).toEqual([])
    // Done wins: bringing it back from a snooze does nothing, and doesn't move it.
    const before = (await store.getChat(chat.id))!.lastActiveAt
    await store.setSnoozed([chat.id], null)
    expect((await store.getChat(chat.id))!.lastActiveAt).toBe(before)
    // Not done again (Undo): snoozed again till the same time.
    await store.setArchived(chat.id, false)
    expect(await store.getChat(chat.id)).toMatchObject({ archivedAt: null, snoozedUntil: 50_000 })
    expect(await store.snoozedChats()).toEqual([{ id: chat.id, until: 50_000 }])
    // Its time passed while it was done: it's just not done.
    await store.setArchivedMany([chat.id], true)
    clock = 60_000
    await store.setArchivedMany([chat.id], false)
    expect((await store.getChat(chat.id))!.snoozedUntil).toBeNull()
    expect(await store.snoozedChats()).toEqual([])
  })

  it('doesn’t list a deleted chat among the snoozed', async () => {
    const chat = await store.createChat(model)
    await store.setSnoozed([chat.id], 50_000)
    await store.deleteChat(chat.id)
    expect(await store.snoozedChats()).toEqual([])
  })

  it('pins chats in the order you pin them, reorders them and unpins one (11.1)', async () => {
    const [a, b, c] = [await store.createChat(model), await store.createChat(model), await store.createChat(model)]
    const pins = async (): Promise<Record<string, number | null>> =>
      Object.fromEntries((await store.listChats()).map((x) => [x.id, x.pinned]))
    expect((await store.getChat(a.id))!.pinned).toBeNull()

    await store.setPinned(b.id, true)
    await store.setPinned(a.id, true)
    // Pinning a pinned chat leaves it where it is.
    await store.setPinned(b.id, true)
    expect(await pins()).toEqual({ [a.id]: 1, [b.id]: 0, [c.id]: null })

    await store.orderPinned([a.id, b.id, c.id])
    // c isn't pinned, so it stays that way.
    expect(await pins()).toEqual({ [a.id]: 0, [b.id]: 1, [c.id]: null })

    // Archiving keeps the pin, for when it comes back.
    await store.setArchived(a.id, true)
    expect((await store.getChat(a.id))!.pinned).toBe(0)
    await store.setPinned(a.id, false)
    await store.setPinned(c.id, true)
    expect(await pins()).toEqual({ [a.id]: null, [b.id]: 1, [c.id]: 2 })
  })

  it('tags chats, renames a tag and deletes it, whatever its case (11.2)', async () => {
    const [a, b, c] = [await store.createChat(model), await store.createChat(model), await store.createChat(model)]
    const tags = async (): Promise<string[][]> =>
      Promise.all([a, b, c].map(async (x) => (await store.getChat(x.id))?.tags ?? ['(deleted)']))
    await store.tagChats([a.id, b.id], 'tax', true)
    await store.tagChats([b.id], 'Tax', true)
    await store.tagChats([b.id, c.id], 'money', true)
    expect(await tags()).toEqual([['tax'], ['tax', 'money'], ['money']])
    await store.tagChats([b.id], 'TAX', false)
    expect(await tags()).toEqual([['tax'], ['money'], ['money']])

    // Renaming into a tag a chat has already merges them; a deleted chat's tags change too.
    await store.tagChats([b.id], 'tax', true)
    await store.deleteChat(c.id)
    await store.renameTag('money', 'Tax')
    expect(await tags()).toEqual([['tax'], ['Tax'], ['(deleted)']])
    await store.restoreChat(c.id)
    expect((await store.getChat(c.id))!.tags).toEqual(['Tax'])

    expect((await store.deleteTag('tax')).sort()).toEqual([a.id, b.id, c.id].sort())
    expect(await tags()).toEqual([[], [], []])
    // A new chat can start with tags, as a copy of another does.
    expect((await store.createChat(model, { tags: ['trips'] })).tags).toEqual(['trips'])
  })

  it('reorders some pinned chats in their own places, leaving the others in theirs (11.1)', async () => {
    const [a, b, c, d] = [
      await store.createChat(model),
      await store.createChat(model),
      await store.createChat(model),
      await store.createChat(model),
    ]
    for (const x of [a, b, c, d]) await store.setPinned(x.id, true)
    const order = async (): Promise<string[]> =>
      (await store.listChats())
        .filter((x) => x.pinned !== null)
        .sort((x, y) => x.pinned! - y.pinned!)
        .map((x) => x.id)
    // b is archived (or outside the sidebar's filter): a drag of the others leaves it second.
    await store.setArchived(b.id, true)
    await store.orderPinned([d.id, c.id, a.id])
    expect(await order()).toEqual([d.id, b.id, c.id, a.id])
    // Undoing Unpin puts c back where it was, which Unpin's Undo does with the listed ones.
    await store.setPinned(c.id, false)
    await store.setPinned(c.id, true)
    await store.orderPinned([d.id, c.id, a.id])
    expect(await order()).toEqual([d.id, b.id, c.id, a.id])
    // A deleted pinned chat keeps its place for Undo, so a new pin goes after it.
    await store.deleteChat(a.id)
    const e = await store.createChat(model)
    await store.setPinned(e.id, true)
    await store.restoreChat(a.id)
    expect(await order()).toEqual([d.id, b.id, c.id, a.id, e.id])
  })

  it('keeps messages in order with their attachments', async () => {
    const chat = await store.createChat(model)
    await store.addMessage({
      chatId: chat.id,
      role: 'user',
      parts: textParts('look'),
      attachments: [{ kind: 'text', name: 'a.txt', mediaType: 'text/plain', data: new TextEncoder().encode('abc') }],
    })
    await store.addMessage({ chatId: chat.id, role: 'assistant', parts: textParts('ok'), model })

    const messages = await store.listMessages(chat.id)
    expect(messages.map((m) => messageText(m))).toEqual(['look', 'ok'])
    expect(messages[1]!.parentId).toBe(messages[0]!.id)
    expect(messages[0]!.attachments).toMatchObject([{ name: 'a.txt', size: 3 }])
    expect(messages[1]!.model).toEqual(model)

    const data = await store.getAttachmentData(messages[0]!.attachments[0]!.id)
    expect(new TextDecoder().decode(data!.data)).toBe('abc')
  })

  it('keeps a picture made mid-reply with the reply, unless the reply is gone (14.6)', async () => {
    const chat = await store.createChat(model)
    const reply = await store.addMessage({ chatId: chat.id, role: 'assistant', parts: textParts('Drawing…'), model })
    const picture = { kind: 'image' as const, name: 'Fox.png', mediaType: 'image/png', data: new Uint8Array([1, 2]) }
    const id = await store.addAttachment(reply.id, picture)
    await store.updateMessage(reply.id, { parts: textParts('Here it is.') })
    const [kept] = await store.listMessages(chat.id)
    expect(kept!.attachments).toMatchObject([{ id, kind: 'image', name: 'Fox.png', size: 2 }])
    expect(await store.attachmentOwner(id)).toEqual({ chatId: chat.id, messageId: reply.id, kind: 'image' })
    await store.deleteMessagesFrom(chat.id, reply.id)
    await expect(store.addAttachment(reply.id, picture)).rejects.toThrow('That reply is gone')
    await expect(store.addAttachment('nope', picture)).rejects.toThrow('That reply is gone')
  })

  it('names a copied picture in a copied reply’s parts: a fork’s card shows its own (Review 2)', async () => {
    const chat = await store.createChat(model)
    const reply = await store.addMessage({ chatId: chat.id, role: 'assistant', parts: [], model })
    const picture = { kind: 'image' as const, name: 'Fox.png', mediaType: 'image/png', data: new Uint8Array([1, 2]) }
    const id = await store.addAttachment(reply.id, picture)
    const made = { attachmentId: id, prompt: 'A fox', model: 'Mock Image' }
    const parts: MessagePart[] = [
      {
        type: 'tool',
        toolCallId: 'c1',
        toolName: 'make_image',
        input: { prompt: 'A fox' },
        state: 'done',
        output: made,
      },
      // As Claude Code passes it back: JSON text.
      {
        type: 'tool',
        toolCallId: 'c2',
        toolName: 'make_image',
        input: {},
        state: 'done',
        output: JSON.stringify(made),
      },
    ]
    await store.updateMessage(reply.id, { parts })
    const other = await store.createChat(model)
    const copy = await store.addMessage({
      chatId: other.id,
      role: 'assistant',
      parts,
      model,
      attachmentsFrom: reply.id,
    })
    const copyId = copy.attachments[0]!.id
    expect(copyId).not.toBe(id)
    expect(copy.parts).toMatchObject([
      { output: { ...made, attachmentId: copyId } },
      { output: JSON.stringify({ ...made, attachmentId: copyId }) },
    ])
    // The original keeps its own.
    expect((await store.listMessages(chat.id))[0]!.parts).toEqual(parts)
  })

  it('puts a summary just before a message, and leaves it out of search', async () => {
    const chat = await store.createChat(model)
    const first = await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('first') })
    const reply = await store.addMessage({ chatId: chat.id, role: 'assistant', parts: textParts('reply') })
    const latest = await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('latest') })

    const usage = { inputTokens: 10, outputTokens: 2 }
    const summary = await store.addMessage({
      chatId: chat.id,
      role: 'summary',
      parts: textParts('They talked about zebras.'),
      usage,
      before: latest.id,
    })
    expect(summary).toMatchObject({ parentId: reply.id, usage })

    const messages = await store.listMessages(chat.id)
    expect(messages.map((m) => m.id)).toEqual([first.id, reply.id, summary.id, latest.id])
    expect(messages[3]!.parentId).toBe(summary.id)
    // New messages still go at the end.
    const next = await store.addMessage({ chatId: chat.id, role: 'assistant', parts: textParts('next') })
    expect((await store.listMessages(chat.id)).at(-1)!.id).toBe(next.id)

    expect(await store.search('zebras')).toEqual([])
  })

  it('deletes a message and everything after it', async () => {
    const chat = await store.createChat(model)
    await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('one') })
    const second = await store.addMessage({ chatId: chat.id, role: 'assistant', parts: textParts('two') })
    await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('three') })

    await store.deleteMessagesFrom(chat.id, second.id)
    expect((await store.listMessages(chat.id)).map((m) => messageText(m))).toEqual(['one'])
  })

  it('soft-deletes chats', async () => {
    const chat = await store.createChat(model)
    await store.deleteChat(chat.id)
    expect(await store.listChats()).toEqual([])
    expect(await store.getChat(chat.id)).toBeNull()
  })

  it('restores a deleted chat, but not messages you had already removed', async () => {
    const chat = await store.createChat(model)
    await store.addMessage({
      chatId: chat.id,
      role: 'user',
      parts: textParts('keep'),
      attachments: [{ kind: 'text', name: 'a.txt', mediaType: 'text/plain', data: new TextEncoder().encode('a') }],
    })
    const regenerated = await store.addMessage({ chatId: chat.id, role: 'assistant', parts: textParts('old reply') })
    await store.deleteMessagesFrom(chat.id, regenerated.id)
    await store.deleteChat(chat.id)

    await store.restoreChat(chat.id)
    expect(await store.getChat(chat.id)).not.toBeNull()
    const messages = await store.listMessages(chat.id)
    expect(messages.map((m) => messageText(m))).toEqual(['keep'])
    expect(await store.getAttachmentData(messages[0]!.attachments[0]!.id)).not.toBeNull()
  })

  it('narrows a search by model, attachment, tag and date, and lists chats by filters alone (11.3)', async () => {
    let at = new Date(2026, 10, 1, 12).getTime()
    const dated = new SqliteChatStore(':memory:', () => at)
    const old = await dated.createChat(model)
    await dated.addMessage({ chatId: old.id, role: 'user', parts: textParts('budget for the trip') })
    await dated.addMessage({
      chatId: old.id,
      role: 'assistant',
      parts: textParts('ok'),
      model: { providerId: 'openai', modelId: 'gpt-5' },
    })
    at = new Date(2026, 10, 18, 12).getTime()
    const recent = await dated.createChat(model)
    await dated.addMessage({
      chatId: recent.id,
      role: 'user',
      parts: textParts('budget receipt'),
      attachments: [{ kind: 'pdf', name: 'r.pdf', mediaType: 'application/pdf', data: new Uint8Array([1]) }],
    })
    await dated.addMessage({ chatId: recent.id, role: 'assistant', parts: textParts('ok'), model })
    await dated.tagChats([recent.id], 'Tax', true)
    const ids = async (query: string): Promise<string[]> => (await dated.search(query)).map((r) => r.chatId)

    expect((await ids('budget')).sort()).toEqual([old.id, recent.id].sort())
    expect(await ids('budget model:GPT')).toEqual([old.id])
    expect(await ids('budget model:openai')).toEqual([old.id])
    expect(await ids('budget model:claude')).toEqual([recent.id])
    expect(await ids('budget has:pdf')).toEqual([recent.id])
    expect(await ids('budget has:image')).toEqual([])
    expect(await ids('budget #tax')).toEqual([recent.id])
    expect(await ids('budget before:2026-11-10')).toEqual([old.id])
    expect(await ids('budget on:2026-11-18')).toEqual([recent.id])
    // Filters alone list the chats that pass them, newest first.
    expect(await ids('after:2026-11')).toEqual([recent.id, old.id])
    expect(await ids('has:attachment')).toEqual([recent.id])
    // A title search is narrowed too.
    await dated.updateChat(old.id, { title: 'Trip budget', titleSource: 'user' })
    expect(await ids('trip has:pdf')).toEqual([])
    // A tag beyond ASCII matches whatever its case, as the window's own check does.
    await dated.tagChats([old.id], 'Été', true)
    expect(await ids('#été')).toEqual([old.id])
    // A tag of two words, quoted, as the filter menu types it.
    await dated.tagChats([old.id], 'travel plans', true)
    expect(await ids('budget #"travel plans"')).toEqual([old.id])
  })

  it('bookmarks messages and images, hidden while deleted and back with Undo (11.12)', async () => {
    const chat = await store.createChat(model)
    await store.updateChat(chat.id, { title: 'Trip' })
    const question = await store.addMessage({
      chatId: chat.id,
      role: 'user',
      parts: textParts('Which  hotel?'),
      attachments: [{ kind: 'image', name: 'map.png', mediaType: 'image/png', data: new Uint8Array([1]) }],
    })
    const reply = await store.addMessage({
      chatId: chat.id,
      role: 'assistant',
      parts: textParts('The one by the sea.'),
    })
    const image = question.attachments[0]!.id
    expect(await store.setBookmark({ kind: 'message', id: reply.id }, true)).toEqual({ chatId: chat.id })
    await store.setBookmark({ kind: 'image', id: image }, true)
    await store.setBookmark({ kind: 'message', id: question.id }, true)
    await store.setBookmark({ kind: 'message', id: question.id }, false)
    expect(await store.setBookmark({ kind: 'message', id: 'gone' }, true)).toBeNull()

    const list = async () => (await store.listBookmarks()).map((b) => [b.target.kind, b.text, b.chatTitle])
    expect((await list()).sort()).toEqual([
      ['image', 'map.png', 'Trip'],
      ['message', 'The one by the sea.', 'Trip'],
    ])
    const [shown] = await store.listMessages(chat.id)
    expect(shown!.attachments[0]!.bookmarked).toBe(true)
    expect((await store.listMessages(chat.id))[1]!.bookmarked).toBe(true)

    await store.deleteChat(chat.id)
    expect(await list()).toEqual([])
    await store.restoreChat(chat.id)
    expect(await list()).toHaveLength(2)
  })

  it('searches titles and message text', async () => {
    const recipes = await store.createChat(model)
    await store.updateChat(recipes.id, { title: 'Pasta recipes', titleSource: 'user' })
    const code = await store.createChat(model)
    await store.addMessage({ chatId: code.id, role: 'user', parts: textParts('How do I debounce a React input?') })

    expect((await store.search('pasta')).map((r) => r.chatId)).toEqual([recipes.id])
    const [hit] = await store.search('debou')
    expect(hit!.chatId).toBe(code.id)
    expect(hit!.snippet).toContain('[[debounce]]')
    expect(await store.search('  ')).toEqual([])
  })

  it('remembers the model a chat had before, for Previous model', async () => {
    const other = { providerId: 'mock', modelId: 'other' }
    const chat = await store.createChat(model)
    expect(chat.previousModel).toBeNull()
    expect((await store.updateChat(chat.id, { model: other })).previousModel).toEqual(model)
    // Other changes, and setting the same model again, leave it.
    expect((await store.updateChat(chat.id, { title: 'T', model: other })).previousModel).toEqual(model)
    expect((await store.updateChat(chat.id, { model })).previousModel).toEqual(other)
    const fromDraft = await store.createChat(model, { previousModel: other })
    expect(fromDraft.previousModel).toEqual(other)
  })

  it('keeps a linked chat on its message, and lists the chats that link to one', async () => {
    const linked = await store.createChat(model)
    const link = (title: string) => ({
      kind: 'chat' as const,
      name: title,
      mediaType: 'text/markdown',
      data: new TextEncoder().encode('A summary.'),
      chat: { chatId: linked.id, title, form: 'summary' as const },
    })
    const first = await store.createChat(model)
    const message = await store.addMessage({
      chatId: first.id,
      role: 'user',
      parts: textParts('see'),
      attachments: [link('Plans')],
    })
    expect(message.attachments[0]).toMatchObject({
      kind: 'chat',
      chat: { chatId: linked.id, title: 'Plans', form: 'summary' },
    })
    const second = await store.createChat(model)
    await store.addMessage({ chatId: second.id, role: 'user', parts: textParts('again'), attachments: [link('Plans')] })
    await store.updateChat(second.id, { title: 'Second' })
    // Linking itself doesn't count.
    await store.addMessage({ chatId: linked.id, role: 'user', parts: textParts('me'), attachments: [link('Plans')] })
    expect((await store.linkedFrom(linked.id)).map((c) => c.id)).toEqual([second.id, first.id])
    await store.deleteMessagesFrom(first.id, message.id)
    expect(await store.linkedFrom(linked.id)).toEqual([{ id: second.id, title: 'Second' }])
  })

  it('keeps the folder a chat is linked to, and the one each message was written in', async () => {
    const chat = await store.createChat(model, { folder: '/dev/mono' })
    expect(chat.folder).toBe('/dev/mono')
    const first = await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('a') })
    // Other changes leave it; null unlinks it.
    expect((await store.updateChat(chat.id, { title: 'T' })).folder).toBe('/dev/mono')
    await store.updateChat(chat.id, { folder: '/dev/mangle' })
    const second = await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('b') })
    expect((await store.updateChat(chat.id, { folder: null })).folder).toBeNull()
    // A copy keeps its original's.
    const copied = await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('c'), folder: '/x' })
    expect([first.folder, second.folder, copied.folder]).toEqual(['/dev/mono', '/dev/mangle', '/x'])
    expect((await store.listMessages(chat.id)).map((m) => m.folder)).toEqual(['/dev/mono', '/dev/mangle', '/x'])
    expect((await store.createChat(model)).folder).toBeNull()
  })

  it('finds active chats before archived ones, so archived matches never push them out', async () => {
    const add = async (title: string, text: string, archived: boolean): Promise<string> => {
      const chat = await store.createChat(model)
      await store.updateChat(chat.id, { title, titleSource: 'user' })
      await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts(text) })
      if (archived) await store.setArchived(chat.id, true)
      return chat.id
    }
    // Old archived chats that match better (more often) than the active one.
    const archived: string[] = []
    for (let i = 0; i < 55; i++) archived.push(await add(`Old ${i}`, 'kiwi kiwi kiwi kiwi', true))
    const active = await add('Now', 'kiwi and other fruit, kiwi aside', false)
    const archivedTitle = await add('Kiwi notes', 'nothing', true)
    const activeTitle = await add('Kiwi plans', 'nothing', false)

    const results = await store.search('kiwi')
    expect(results.slice(0, 2).map((r) => r.chatId)).toEqual([activeTitle, active])
    expect(results.slice(0, 2).every((r) => !r.archived)).toBe(true)
    expect(results[2]).toMatchObject({ chatId: archivedTitle, archived: true })
    expect(results.slice(3).every((r) => r.archived && archived.includes(r.chatId))).toBe(true)
  })

  it('lists the text you sent, newest first and each once, for ↑ in the composer', async () => {
    const first = await store.createChat(model)
    const second = await store.createChat(model)
    const gone = await store.createChat(model)
    await store.addMessage({ chatId: first.id, role: 'user', parts: textParts('Fix grammar') })
    await store.addMessage({ chatId: first.id, role: 'assistant', parts: textParts('Fixed.') })
    await store.addMessage({ chatId: second.id, role: 'user', parts: textParts('Explain this') })
    await store.addMessage({ chatId: second.id, role: 'user', parts: [] })
    await store.addMessage({ chatId: gone.id, role: 'user', parts: textParts('Deleted chat') })
    await store.addMessage({ chatId: first.id, role: 'user', parts: textParts('Fix grammar') })
    await store.deleteChat(gone.id)

    expect(await store.listSentTexts(10)).toEqual(['Fix grammar', 'Explain this'])
    expect(await store.listSentTexts(1)).toEqual(['Fix grammar'])
    expect(await store.listSentTexts(0)).toEqual([])
  })

  it('lists sent text as grouping every message by its text did, stopping once it has enough', async () => {
    // A history with texts sent again, from chats deleted later, and replies between.
    const chats = await Promise.all([1, 2, 3, 4].map(() => store.createChat(model)))
    let seed = 7
    const random = (n: number): number => (seed = (seed * 48271) % 2147483647) % n
    for (let i = 0; i < 400; i++) {
      const chat = chats[random(chats.length)]!
      const role = random(3) === 0 ? 'assistant' : 'user'
      const parts = random(10) === 0 ? [] : textParts(`text ${random(60)}`)
      const message = await store.addMessage({ chatId: chat.id, role, parts })
      if (random(15) === 0) await store.deleteMessagesFrom(chat.id, message.id)
    }
    await store.deleteChat(chats[3]!.id)
    // The query listSentTexts had before.
    const grouped = (limit: number): string[] =>
      rawDb(store)
        .prepare(
          `SELECT m.content FROM messages m JOIN chats ON chats.id = m.chat_id
           WHERE m.role = 'user' AND m.content != '' AND m.deleted_at IS NULL AND chats.deleted_at IS NULL
           GROUP BY m.content ORDER BY MAX(m.rowid) DESC LIMIT ?`,
        )
        .pluck()
        .all(limit) as string[]
    for (const limit of [1, 2, 5, 20, 59, 60, 61, 500]) expect(await store.listSentTexts(limit)).toEqual(grouped(limit))
    expect((await store.listSentTexts(500)).length).toBeGreaterThan(40)
  })

  it('finds edited text and forgets the old text', async () => {
    const chat = await store.createChat(model)
    const message = await store.addMessage({
      chatId: chat.id,
      role: 'assistant',
      parts: textParts('draft'),
      status: 'streaming',
    })
    await store.updateMessage(message.id, { parts: textParts('final answer'), status: 'complete' })
    expect(await store.search('draft')).toEqual([])
    expect(await store.search('final')).toHaveLength(1)
  })

  it('saves why a reply ended', async () => {
    const chat = await store.createChat(model)
    const reply = await store.addMessage({ chatId: chat.id, role: 'assistant', parts: [], status: 'streaming' })
    expect(reply.finishReason).toBeNull()
    expect((await store.updateMessage(reply.id, { status: 'complete', finishReason: 'length' })).finishReason).toBe(
      'length',
    )
  })

  it('deletes attachments with their messages, and purges everything a month later', async () => {
    const count = (table: string): number =>
      (rawDb(store).prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n
    const attach = (name: string) => [
      { kind: 'text' as const, name, mediaType: 'text/plain', data: new TextEncoder().encode(name) },
    ]
    const gone = await store.createChat(model)
    const old = await store.addMessage({
      chatId: gone.id,
      role: 'user',
      parts: textParts('old'),
      attachments: attach('a'),
    })
    const kept = await store.createChat(model)
    await store.addMessage({ chatId: kept.id, role: 'user', parts: textParts('keep'), attachments: attach('b') })
    const edited = await store.addMessage({
      chatId: kept.id,
      role: 'user',
      parts: textParts('edited away'),
      attachments: attach('c'),
    })

    await store.deleteChat(gone.id)
    await store.deleteMessagesFrom(kept.id, edited.id)
    expect(await store.getAttachmentData(old.attachments[0]!.id)).toBeNull()
    expect(await store.getAttachmentData(edited.attachments[0]!.id)).toBeNull()

    // A deleted project (8.6) goes with them: its instructions shouldn't linger.
    await store.deleteProject((await store.createProject('Old', '/u/old')).id)

    await store.purgeDeleted() // too soon: still there for a future sync
    expect([count('chats'), count('messages'), count('attachments'), count('projects')]).toEqual([2, 3, 3, 1])

    clock += KEEP_DELETED_FOR + 1
    await store.purgeDeleted()
    expect([count('chats'), count('messages'), count('attachments'), count('projects')]).toEqual([1, 1, 1, 0])
    expect(await store.search('old')).toEqual([])
    expect((await store.listMessages(kept.id)).map((m) => messageText(m))).toEqual(['keep'])
  })

  it('keeps the tool log by chat, newest first, and erases it with its chat (9.3)', async () => {
    const a = await store.createChat(model)
    const b = await store.createChat(model)
    const run = (chatId: string, toolName: string, startedAt: number) => ({
      id: `${chatId}-${startedAt}`,
      chatId,
      messageId: 'm',
      toolCallId: `c${startedAt}`,
      toolName,
      model,
      input: { url: 'https://example.com' },
      output: 'Page',
      outputLength: 4,
      outcome: 'done' as const,
      allowedBy: 'asked' as const,
      summary: 'Read example.com',
      startedAt,
      finishedAt: startedAt + 1,
    })
    await store.addToolRun(run(a.id, 'fetch_page', 1))
    await store.addToolRun({ ...run(a.id, 'look_up', 2), outcome: 'denied', allowedBy: null, reason: 'No.' })
    await store.addToolRun(run(b.id, 'fetch_page', 3))
    expect((await store.listToolRuns()).map((r) => r.startedAt)).toEqual([3, 2, 1])
    expect((await store.listToolRuns({ chatId: a.id })).map((r) => r.toolName)).toEqual(['look_up', 'fetch_page'])
    expect(await store.listToolRuns({ toolName: 'look_up' })).toEqual([
      expect.objectContaining({
        outcome: 'denied',
        allowedBy: null,
        reason: 'No.',
        input: { url: 'https://example.com' },
      }),
    ])
    // Its chat's title comes with it, a deleted one's too (12.30).
    expect((await store.listToolRuns({ chatId: b.id }))[0]!.chat).toEqual({ title: b.title, deleted: false })
    await store.deleteChat(b.id)
    expect((await store.listToolRuns({ chatId: b.id }))[0]!.chat).toEqual({ title: b.title, deleted: true })
    store.eraseChat(a.id)
    expect((await store.listToolRuns()).map((r) => r.chatId)).toEqual([b.id])
  })

  it('erases chats unused for longer than Keep chats, and what you delete within the hour', async () => {
    const day = 24 * 60 * 60 * 1000
    const count = (table: string): number =>
      (rawDb(store).prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n
    const attach = [{ kind: 'text' as const, name: 'a.txt', mediaType: 'text/plain', data: new Uint8Array([1]) }]
    const old = await store.createChat(model)
    await store.addMessage({ chatId: old.id, role: 'user', parts: textParts('ancient'), attachments: attach })
    await store.addPin(old.id, { name: 'Note', text: 'pinned', messageId: null })
    const archived = await store.createChat(model)
    await store.setArchived(archived.id, true)
    clock += 40 * day
    // Started long ago, but used today: kept.
    const used = await store.createChat(model)
    clock -= 40 * day
    await store.addMessage({ chatId: archived.id, role: 'user', parts: textParts('old too') })
    clock += 40 * day
    await store.addMessage({ chatId: used.id, role: 'user', parts: textParts('recent') })
    const deleted = await store.createChat(model)
    await store.addMessage({ chatId: deleted.id, role: 'user', parts: textParts('deleted today') })
    await store.deleteChat(deleted.id)
    const prompt = await store.createPrompt('gone')
    await store.deletePrompt(prompt.id)

    expect(await store.countUnusedChats(30 * day)).toBe(2)
    expect(await store.countUnusedChats(90 * day)).toBe(0)

    // Undo and "Reopen deleted chat" still have their hour.
    await store.purgeDeleted(30 * day)
    expect((await store.listChats()).map((c) => c.id)).toEqual([used.id])
    expect([count('chats'), count('attachments'), count('pins')]).toEqual([2, 0, 0])
    expect(await store.search('ancient')).toEqual([])

    clock += 60 * 60 * 1000 + 1
    await store.purgeDeleted(30 * day)
    expect(count('chats')).toBe(1)
    // A deleted prompt isn't a chat: it keeps the usual 30 days.
    expect(count('prompts')).toBe(1)

    // The chat on screen, or one replying, waits for the purge after.
    clock += 40 * day
    await store.purgeDeleted(30 * day, [used.id])
    expect((await store.listChats()).map((c) => c.id)).toEqual([used.id])
    await store.purgeDeleted(30 * day)
    expect(await store.listChats()).toEqual([])
  })

  it('never erases a pinned chat for Keep chats, unless it was deleted (11.1)', async () => {
    const day = 24 * 60 * 60 * 1000
    const pinned = await store.createChat(model)
    await store.setPinned(pinned.id, true)
    const deleted = await store.createChat(model)
    await store.setPinned(deleted.id, true)
    await store.deleteChat(deleted.id)
    // One that isn't pinned goes.
    await store.createChat(model)
    clock += 40 * day
    expect(await store.countUnusedChats(30 * day)).toBe(1)
    await store.purgeDeleted(30 * day)
    expect((await store.listChats()).map((c) => c.id)).toEqual([pinned.id])
    expect(rawDb(store).prepare('SELECT id FROM chats').all()).toEqual([{ id: pinned.id }])
  })

  it('never erases a snoozed chat for Keep chats while it waits', async () => {
    const day = 24 * 60 * 60 * 1000
    const snoozed = await store.createChat(model)
    await store.setSnoozed([snoozed.id], clock + 60 * day)
    await store.createChat(model)
    clock += 40 * day
    expect(await store.countUnusedChats(30 * day)).toBe(1)
    await store.purgeDeleted(30 * day)
    expect((await store.listChats()).map((c) => c.id)).toEqual([snoozed.id])
  })

  it('shrinks the write-ahead log back after a big attachment', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'pockagent-db-')), 'chats.sqlite')
    const onDisk = new SqliteChatStore(path)
    const chat = await onDisk.createChat(model)
    const data = new Uint8Array(3 * WAL_SIZE_LIMIT).fill(7)
    const attachment = { kind: 'image' as const, name: 'big.png', mediaType: 'image/png', data }
    await onDisk.addMessage({ chatId: chat.id, role: 'user', parts: textParts('a big one'), attachments: [attachment] })
    expect(statSync(`${path}-wal`).size).toBeGreaterThan(data.byteLength)
    rawDb(onDisk).pragma('wal_checkpoint(PASSIVE)')
    // The next write starts the log again, cut back to the limit.
    await onDisk.addMessage({ chatId: chat.id, role: 'user', parts: textParts('a small one') })
    expect(statSync(`${path}-wal`).size).toBeLessThanOrEqual(WAL_SIZE_LIMIT)
    onDisk.close()
  })

  it('leaves nothing of a purged chat in the file, search index included', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'pockagent-db-')), 'chats.sqlite')
    let now = 1000
    const onDisk = new SqliteChatStore(path, () => now)
    const chat = await onDisk.createChat(model)
    await onDisk.addMessage({ chatId: chat.id, role: 'user', parts: textParts('zebracorn plans') })
    rawDb(onDisk).pragma('wal_checkpoint(TRUNCATE)')
    now += 31 * 24 * 60 * 60 * 1000
    await onDisk.purgeDeleted(30 * 24 * 60 * 60 * 1000)
    // The purge empties the write-ahead log itself, so neither file has it.
    expect(readFileSync(path, 'latin1')).not.toContain('zebracorn')
    expect(readFileSync(`${path}-wal`, 'latin1')).toBe('')
    onDisk.close()
  })

  it('saves prompts, lists them by name and changes only what a patch names', async () => {
    const review = await store.createPrompt('review')
    await store.createPrompt('Explain')
    expect(review).toMatchObject({ name: 'review', text: '', model: null, systemPrompt: null, attachments: [] })

    await store.updatePrompt(review.id, {
      text: 'Review this code.',
      model,
      systemPrompt: 'You are a strict reviewer.',
    })
    await store.updatePrompt(review.id, { name: 'Code review' })
    expect((await store.listPrompts()).map((p) => p.name)).toEqual(['Code review', 'Explain'])
    expect((await store.listPrompts())[0]).toMatchObject({
      text: 'Review this code.',
      model,
      systemPrompt: 'You are a strict reviewer.',
    })

    // Null goes back to the chat's own model and system prompt.
    const back = await store.updatePrompt(review.id, { model: null, systemPrompt: null })
    expect(back).toMatchObject({ model: null, systemPrompt: null, text: 'Review this code.' })
  })

  it('keeps a prompt’s schedule, counting from when it was set, and when it last ran (9.15)', async () => {
    let now = 1_000
    const timed = new SqliteChatStore(':memory:', () => now)
    const brief = await timed.createPrompt('Brief')
    expect(brief).toMatchObject({ schedule: null, scheduledAt: null })
    const schedule = { kind: 'days' as const, days: [1, 2, 3, 4, 5], time: '09:00' }
    now = 2_000
    expect(await timed.updatePrompt(brief.id, { schedule })).toMatchObject({ schedule, scheduledAt: 2_000 })
    // Another change leaves the schedule's time alone.
    now = 3_000
    expect(await timed.updatePrompt(brief.id, { text: 'Hi' })).toMatchObject({ schedule, scheduledAt: 2_000 })
    await timed.markScheduled(brief.id, 4_000)
    expect((await timed.getPrompt(brief.id))?.scheduledAt).toBe(4_000)
    expect(await timed.updatePrompt(brief.id, { schedule: null })).toMatchObject({ schedule: null, scheduledAt: null })
  })

  it('keeps a saved prompt’s attachments, served like a message’s, and purges deleted ones later', async () => {
    const count = (table: string): number =>
      (rawDb(store).prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n
    const file = (name: string) => ({
      kind: 'text' as const,
      name,
      mediaType: 'text/plain',
      data: new TextEncoder().encode(name),
    })
    const kept = await store.createPrompt('Kept')
    await store.addPromptAttachment(kept.id, file('style.md'))
    await store.addPromptAttachment(kept.id, file('old.md'))
    const [style, old] = (await store.listPrompts())[0]!.attachments
    expect(style).toMatchObject({ name: 'style.md', kind: 'text', size: 8 })
    expect(new TextDecoder().decode((await store.getAttachmentData(style!.id))!.data)).toBe('style.md')

    await store.removePromptAttachment(old!.id)
    expect((await store.listPrompts())[0]!.attachments.map((a) => a.name)).toEqual(['style.md'])
    expect(await store.getAttachmentData(old!.id)).toBeNull()

    const gone = await store.createPrompt('Gone')
    await store.addPromptAttachment(gone.id, file('gone.md'))
    await store.deletePrompt(gone.id)
    expect((await store.listPrompts()).map((p) => p.name)).toEqual(['Kept'])
    expect(await store.getPrompt(gone.id)).toBeNull()
    expect((await store.getPrompt(kept.id))!.attachments.map((a) => a.name)).toEqual(['style.md'])
    // A deleted prompt can't take new files, say from an editor left open.
    await expect(store.addPromptAttachment(gone.id, file('late.md'))).rejects.toThrow(/no longer exists/)

    await store.purgeDeleted() // too soon: still there for a future sync
    expect([count('prompts'), count('prompt_attachments')]).toEqual([2, 3])
    clock += KEEP_DELETED_FOR + 1
    await store.purgeDeleted()
    expect([count('prompts'), count('prompt_attachments')]).toEqual([1, 1])
  })

  it('keeps a saved prompt’s audio with its transcript, so it isn’t transcribed again', async () => {
    const prompt = await store.createPrompt('Standup')
    await store.addPromptAttachment(prompt.id, {
      kind: 'audio',
      name: 'memo.m4a',
      mediaType: 'audio/mp4',
      data: new Uint8Array(4),
      audio: { seconds: 12, words: 3, transcript: 'Ship it today.' },
    })
    const [memo] = (await store.getPrompt(prompt.id))!.attachments
    expect(memo).toMatchObject({ kind: 'audio', audio: { seconds: 12, words: 3 } })
    expect((await store.getAttachmentData(memo!.id))!.text).toBe('Ship it today.')
    expect(await promptFiles(store, (await store.getPrompt(prompt.id))!)).toEqual([
      {
        kind: 'audio',
        name: 'memo.m4a',
        mediaType: 'audio/mp4',
        data: new Uint8Array(4),
        audio: { seconds: 12, words: 3, transcript: 'Ship it today.' },
      },
    ])
  })

  it('keeps which video a soundtrack is from (8.13)', async () => {
    const chat = await store.createChat(model)
    const sound = {
      kind: 'audio' as const,
      name: 'Call.m4a',
      mediaType: 'audio/mp4',
      data: new Uint8Array(4),
      audio: { seconds: 60, words: 2, video: 'Call.mov', transcript: 'Hi there.' },
    }
    await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('Notes?'), attachments: [sound] })
    const [message] = await store.listMessages(chat.id)
    expect(message!.attachments[0]!.audio).toEqual({ seconds: 60, words: 2, video: 'Call.mov' })
  })

  it('keeps a saved prompt’s image with its description, for models that can’t see', async () => {
    const prompt = await store.createPrompt('Diagram')
    const png = { kind: 'image' as const, name: 'flow.png', mediaType: 'image/png', data: new Uint8Array(4) }
    await store.addPromptAttachment(prompt.id, { ...png, description: 'A flow chart.' })
    await store.addPromptAttachment(prompt.id, { ...png, name: 'old.png' })
    const [flow, old] = (await store.getPrompt(prompt.id))!.attachments
    expect([flow!.described, old!.described]).toEqual([true, undefined])
    // An image saved before descriptions, described later from its ⋯.
    expect(await store.setPromptAttachmentText(old!.id, 'A screenshot.')).toBe(true)
    expect((await store.getPrompt(prompt.id))!.attachments[1]!.described).toBe(true)
    expect(await promptFiles(store, (await store.getPrompt(prompt.id))!)).toEqual([
      { ...png, description: 'A flow chart.' },
      { ...png, name: 'old.png', description: 'A screenshot.' },
    ])
    // Removed while it was being described: nothing to save it on.
    await store.removePromptAttachment(flow!.id)
    expect(await store.setPromptAttachmentText(flow!.id, 'Too late.')).toBe(false)
  })

  it('marks interrupted replies as stopped', async () => {
    const chat = await store.createChat(model)
    await store.addMessage({ chatId: chat.id, role: 'assistant', parts: textParts('half'), status: 'streaming' })
    await store.recoverInterrupted()
    expect((await store.listMessages(chat.id))[0]).toMatchObject({ status: 'stopped', finishReason: 'interrupted' })
  })

  it('marks a reply the Mac’s sleep stopped as interrupted, since nothing will carry it on now', async () => {
    const chat = await store.createChat(model)
    const half = await store.addMessage({
      chatId: chat.id,
      role: 'assistant',
      parts: textParts('half'),
      status: 'streaming',
    })
    await store.updateMessage(half.id, { status: 'stopped', finishReason: 'slept' })
    await store.recoverInterrupted()
    expect((await store.listMessages(chat.id))[0]).toMatchObject({ status: 'stopped', finishReason: 'interrupted' })
  })
})

/** Each statement `run` sends to SQLite, with how SQLite plans to run it (EXPLAIN QUERY PLAN). */
async function plansOf(
  store: SqliteChatStore,
  run: () => Promise<unknown>,
): Promise<{ sql: string; plan: string[] }[]> {
  const db = rawDb(store)
  const prepare = db.prepare.bind(db)
  const seen: { sql: string; args: unknown[] }[] = []
  ;(db as unknown as { prepare: (sql: string) => Database.Statement }).prepare = (sql: string) => {
    const statement = prepare(sql)
    for (const method of ['run', 'get', 'all'] as const) {
      const call = statement[method].bind(statement) as (...args: unknown[]) => unknown
      Object.assign(statement, { [method]: (...args: unknown[]) => (seen.push({ sql, args }), call(...args)) })
    }
    return statement
  }
  try {
    await run()
  } finally {
    Object.assign(db, { prepare })
  }
  return seen.map(({ sql, args }) => ({
    sql: sql.replace(/\s+/g, ' ').trim(),
    plan: (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...args) as { detail: string }[]).map((r) => r.detail),
  }))
}

/**
 * The steps that read a whole table, or a whole index that isn't partial (one that only holds the
 * rows a query is for). Reading every message is slow: its text comes before most columns. Not a
 * WITH query's own rows, or a JSON list's. An automatic index is one SQLite builds for the query
 * by reading the whole table first.
 */
function fullScans(store: SqliteChatStore, plans: { sql: string; plan: string[] }[]): string[] {
  const names = (type: string, where = ''): string[] =>
    rawDb(store).prepare(`SELECT name FROM sqlite_master WHERE type = ? ${where}`).pluck().all(type) as string[]
  const partial = new Set(names('index', "AND sql LIKE '% WHERE %'"))
  const tables = names('table')
  return plans.flatMap(({ sql, plan }) => {
    // A table, or the name a query gives it (`messages m`, `messages AS latest`).
    const named = new Set(tables)
    for (const table of tables) {
      for (const [, alias] of sql.matchAll(new RegExp(`\\b${table}\\s+(?:AS\\s+)?(\\w+)`, 'gi'))) named.add(alias!)
    }
    const scan = (step: string): boolean =>
      named.has(/^SCAN (\w+)/.exec(step)?.[1] ?? '') &&
      !step.includes('VIRTUAL TABLE') &&
      !partial.has(/USING (?:COVERING )?INDEX (\w+)/.exec(step)?.[1] ?? '')
    return plan.filter((step) => scan(step) || step.includes(' AUTOMATIC ')).map((step) => `${step}  ←  ${sql}`)
  })
}

describe('query plans', () => {
  let store: SqliteChatStore
  beforeEach(() => {
    store = new SqliteChatStore(':memory:', () => Date.now())
  })

  it('reads no whole table at launch: replies a quit left running, and the purge', async () => {
    const plans = await plansOf(store, async () => {
      await store.recoverInterrupted()
      await store.purgeDeleted(null)
    })
    expect(plans.length).toBeGreaterThan(5)
    expect(fullScans(store, plans)).toEqual([])
  })

  it('deletes, restores and erases a chat with its workers without reading every chat', async () => {
    const parent = await store.createChat(model)
    const worker = await store.createChat(model, { startedFrom: parent.id, handOff: 'h1' })
    const plans = await plansOf(store, async () => {
      await store.deleteChat(parent.id)
      await store.restoreChat(parent.id)
      await store.purgeDeleted(-1)
    })
    // Finding its workers, that is: looking for chats unused long enough reads every chat anyway.
    const finding = plans.filter(({ sql }) => sql.includes('started_from = ?'))
    expect(finding.length).toBeGreaterThan(2)
    expect(fullScans(store, finding)).toEqual([])
    // The purge erased both, the worker with its parent.
    expect(await store.getChat(worker.id)).toBeNull()
  })

  it('lists chats by their newest message without reading the messages themselves', async () => {
    const chat = await store.createChat(model)
    await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('Hi') })
    const plans = await plansOf(store, async () => {
      await store.listChats()
      await store.getChat(chat.id)
    })
    // Each chat's newest message, from the index alone: no message row is read.
    for (const { plan } of plans)
      expect(plan).toContain('SEARCH latest USING COVERING INDEX messages_by_chat_latest (chat_id=?)')
    // The list reads every chat, but no message.
    expect(fullScans(store, plans).filter((step) => !step.startsWith('SCAN chats '))).toEqual([])
  })

  it('reads no whole table for Retry, deleting a version, Bookmarks or settling two replies', async () => {
    const chat = await store.createChat(model)
    const say = (role: 'user' | 'assistant', text: string, parentId?: string | null) =>
      store.addMessage({ chatId: chat.id, role, parts: textParts(text), parentId })
    const q = await say('user', 'Q')
    const a1 = await say('assistant', 'A1')
    const a2 = await say('assistant', 'A2', q.id)
    await say('user', 'Q again')
    const a3 = await say('assistant', 'A3')
    await store.setBookmark({ kind: 'message', id: q.id }, true)
    await store.compare(a1.id, a2.id)
    const plans = await plansOf(store, async () => {
      await store.listBookmarks()
      await store.settleComparison(a1.id)
      await store.deleteMessagesFrom(chat.id, a3.id)
      await store.deleteVersion(chat.id, a2.id)
    })
    // deleteVersion reads its chat's messages (by chat_id) to find the versions, and that's all.
    expect(fullScans(store, plans)).toEqual([])
  })
})

describe('search, best matches first', () => {
  // As search() was before it asked for active and archived chats' matches apart (10x win hunt).
  const CHAT_COLUMNS = `chats.*, COALESCE(
    (SELECT latest.created_at FROM messages latest
     WHERE latest.chat_id = chats.id AND latest.deleted_at IS NULL ORDER BY latest.position DESC LIMIT 1),
    chats.created_at) AS last_active_at`
  type Row = { id: string; title: string; last_active_at: number; archived_at: number | null }
  function searchAsBefore(store: SqliteChatStore, query: string, now: number): SearchResult[] {
    const { text, filters } = parseSearch(query, now)
    const only = (
      store as unknown as { filterSql(f: SearchFilters): { sql: string; params: (string | number)[] } }
    ).filterSql(filters)
    const db = rawDb(store)
    const titles = db
      .prepare(
        `SELECT ${CHAT_COLUMNS} FROM chats WHERE deleted_at IS NULL AND title LIKE ? ESCAPE '\\'${only.sql}
         ORDER BY archived_at IS NOT NULL, last_active_at DESC LIMIT 20`,
      )
      .all(`%${text.trim().replace(/[\\%_]/g, '\\$&')}%`, ...only.params) as Row[]
    const messages = db
      .prepare(
        `SELECT ${CHAT_COLUMNS}, m.id AS message_id, snippet(messages_fts, 0, '[[', ']]', '…', 12) AS snippet
         FROM messages_fts
         JOIN messages m ON m.rowid = messages_fts.rowid
         JOIN chats ON chats.id = m.chat_id
         WHERE messages_fts MATCH ? AND m.deleted_at IS NULL AND chats.deleted_at IS NULL${only.sql}
         ORDER BY chats.archived_at IS NOT NULL, rank LIMIT 50`,
      )
      .all(toFtsQuery(text), ...only.params) as (Row & { snippet: string; message_id: string })[]
    const results = new Map<string, SearchResult>()
    const result = (row: Row, snippet: string | null, messageId: string | null): SearchResult => ({
      chatId: row.id,
      title: row.title,
      snippet,
      messageId,
      lastActiveAt: row.last_active_at,
      archived: row.archived_at !== null,
    })
    for (const row of titles) results.set(row.id, result(row, null, null))
    for (const row of messages) if (!results.has(row.id)) results.set(row.id, result(row, row.snippet, row.message_id))
    return [...results.values()].sort((a, b) => Number(a.archived) - Number(b.archived))
  }

  /** 70 chats of 12 messages from a few words: archived, deleted, tagged, other models, images. */
  async function generatedStore() {
    const clock = { at: Date.UTC(2026, 11, 1) }
    const now = clock.at + 1e9
    const store = new SqliteChatStore(':memory:', () => (clock.at += 1000))
    // Few words, so many messages match and many rank the same; a word only some chats have.
    const words = ['river', 'stone', 'cloud', 'maple', 'ember', 'harbor', 'lantern', 'meadow', 'quartz', 'willow']
    let seed = 11
    const random = (n: number): number => (seed = (seed * 48271) % 2147483647) % n
    const sentence = (): string => Array.from({ length: 2 + random(6) }, () => words[random(words.length)]).join(' ')
    const chats = []
    for (let c = 0; c < 70; c++) {
      const chat = await store.createChat(c % 9 === 0 ? { providerId: 'openai', modelId: 'gpt-test' } : model)
      await store.updateChat(chat.id, { title: c % 10 === 0 ? `Maple notes ${c}` : `Chat ${c}` })
      chats.push(chat)
      for (let i = 0; i < 12; i++) {
        const role = i % 2 ? 'assistant' : 'user'
        const parts = textParts(`${sentence()}${c % 13 === 0 ? ' zephyr' : ''}`)
        const message = await store.addMessage({
          chatId: chat.id,
          role,
          parts,
          ...(role === 'assistant'
            ? { model: c % 9 === 0 ? { providerId: 'openai', modelId: 'gpt-test' } : model }
            : {}),
          ...(i === 2 && c % 8 === 0
            ? { attachments: [{ kind: 'image', name: 'a.png', mediaType: 'image/png', data: new Uint8Array(1) }] }
            : {}),
        } as Parameters<typeof store.addMessage>[0])
        if (random(20) === 0) await store.deleteMessagesFrom(chat.id, message.id)
      }
    }
    for (const [c, chat] of chats.entries()) {
      if (c % 4 === 0) await store.setArchived(chat.id, true)
      if (c % 17 === 0) await store.deleteChat(chat.id)
    }
    await store.tagChats(
      chats.filter((_, c) => c % 3 === 0).map((chat) => chat.id),
      'work',
      true,
    )
    return { store, chats, clock, now }
  }
  const QUERIES = [
    'river',
    'stone cloud',
    'harbor lantern meadow',
    'map',
    'q',
    'w',
    'zephyr',
    'zeph',
    'maple',
    'nothinglikethis',
    'river #work',
    'stone model:gpt',
    'ember has:image',
    'cloud after:2026-12-01',
    'cloud before:2026-12-01',
    'zephyr #work model:openai',
    'willow quartz',
  ]

  it('finds what it did, in the same order, with the same snippets and filters', async () => {
    const { store, clock, now } = await generatedStore()
    clock.at = now
    for (const query of QUERIES) {
      const found = await store.search(query)
      expect(found, query).toEqual(searchAsBefore(store, query, now))
    }
    // A common word fills the limit with active chats; a rarer one runs out of them and goes on to
    // archived ones. Both with snippets.
    const river = await store.search('river')
    expect(river.filter((r) => r.messageId).length).toBeGreaterThan(30)
    expect(river.find((r) => r.snippet)?.snippet).toContain('[[river]]')
    const zephyr = await store.search('zephyr')
    expect(zephyr.some((r) => r.archived) && zephyr.some((r) => !r.archived)).toBe(true)
  })

  it('finds the same with most chats archived, all of them, or none', async () => {
    // "Move old chats to Done" leaves only the newest few active.
    const { store, chats, clock, now } = await generatedStore()
    const saved = chats.filter((_, c) => c % 17 !== 0)
    const keepActive = async (active: number): Promise<void> => {
      for (const [i, chat] of saved.entries())
        await store.setArchived(chat.id, i >= saved.length - active ? false : true)
    }
    for (const active of [3, 0, saved.length, 1, Math.floor(saved.length / 2) + 1, Math.floor(saved.length / 2)]) {
      await keepActive(active)
      clock.at = now
      for (const query of QUERIES) {
        expect(await store.search(query), `${query} with ${active} active`).toEqual(searchAsBefore(store, query, now))
      }
    }
    await keepActive(3)
    clock.at = now
    const river = await store.search('river')
    expect(river.some((r) => !r.archived)).toBe(true)
    expect(river.filter((r) => r.archived).length).toBeGreaterThan(10)
    // The active query only reads the active chats' matches: it gets a list of them from the index.
    const plans = await plansOf(store, () => store.search('river'))
    const active = plans.find(({ sql }) => sql.includes('messages_fts MATCH') && sql.includes('archived_at IS NULL'))
    expect(active?.plan.join(' | ')).toContain(
      'SEARCH messages USING COVERING INDEX messages_by_chat_latest (chat_id=?)',
    )
  })

  it('asks FTS5 for matches best first, so a common word stops at the limit', async () => {
    const store = new SqliteChatStore(':memory:', () => Date.now())
    const chat = await store.createChat(model)
    await store.addMessage({ chatId: chat.id, role: 'user', parts: textParts('river stone') })
    const plans = await plansOf(store, () => store.search('river'))
    const messageQueries = plans.filter(({ sql }) => sql.includes('messages_fts MATCH'))
    expect(messageQueries.length).toBeGreaterThan(0)
    for (const { plan } of messageQueries) {
      // FTS5 does the ordering itself: nothing sorts every match afterwards.
      expect(plan.join(' | ')).not.toContain('USE TEMP B-TREE FOR ORDER BY')
      expect(plan.join(' | ')).toContain('SEARCH messages USING COVERING INDEX messages_deleted')
    }
  })
})

describe('migrations', () => {
  it('makes the indexes at open, leaving the schema version, and makes them only once', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'pockagent-db-')), 'chats.sqlite')
    // As 0.9.4 left it: every migration, and none of the indexes.
    const db = new Database(path)
    MIGRATIONS.forEach((m) => db.exec(m))
    db.pragma(`user_version = ${MIGRATIONS.length}`)
    db.close()
    const names = [...INDEXES.matchAll(/CREATE INDEX IF NOT EXISTS (\w+)/g)].map((m) => m[1]!)
    expect(names.length).toBeGreaterThan(0)
    // Never in a migration too: one there would fail on a file that already has it.
    for (const name of names) expect(MIGRATIONS.filter((m) => new RegExp(`\\b${name}\\b`).test(m))).toEqual([])

    const schema = (store: SqliteChatStore) => ({
      objects: rawDb(store).prepare('SELECT type, name, sql FROM sqlite_master ORDER BY name').all(),
      changes: rawDb(store).pragma('schema_version', { simple: true }),
      version: rawDb(store).pragma('user_version', { simple: true }),
    })
    const first = new SqliteChatStore(path)
    const opened = schema(first)
    expect(opened.version).toBe(MIGRATIONS.length)
    const indexes = rawDb(first).prepare("SELECT name FROM sqlite_master WHERE type = 'index'").pluck().all()
    expect(indexes).toEqual(expect.arrayContaining(names))
    // Replaced by messages_by_chat_latest.
    expect(indexes).not.toContain('messages_by_chat')
    first.close()

    const again = new SqliteChatStore(path)
    expect(schema(again)).toEqual(opened)
    again.close()
  })
  it('turns v1 text messages into parts and links each to the one before', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'pockagent-db-')), 'chats.sqlite')
    const v1 = new Database(path)
    v1.exec(MIGRATIONS[0]!)
    v1.pragma('user_version = 1')
    v1.exec(`
      INSERT INTO chats VALUES ('c', 'Old', 'auto', 'anthropic', 'claude-test', 1, 1, NULL);
      INSERT INTO messages (id, chat_id, position, role, content, status, created_at, updated_at)
        VALUES ('m1', 'c', 0, 'user', 'hello', 'complete', 1, 1), ('m2', 'c', 1, 'assistant', 'hi!', 'complete', 2, 2),
               ('m3', 'c', 2, 'assistant', '', 'error', 3, 3);
    `)
    v1.close()

    const store = new SqliteChatStore(path)
    const messages = await store.listMessages('c')
    expect(messages.map((m) => m.parts)).toEqual([
      [{ type: 'text', text: 'hello' }],
      [{ type: 'text', text: 'hi!' }],
      [],
    ])
    expect(messages.map((m) => m.parentId)).toEqual([null, 'm1', 'm2'])
    expect(await store.search('hello')).toHaveLength(1)
    store.close()
  })
  it('fills the usage log from the usage replies and summaries saved before it', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'pockagent-db-')), 'chats.sqlite')
    // As the app was just before the usage log: every migration up to it.
    const db = new Database(path)
    const upTo = MIGRATIONS.findIndex((m) => m.includes('CREATE TABLE usage_log'))
    MIGRATIONS.slice(0, upTo).forEach((m) => db.exec(m))
    db.pragma(`user_version = ${upTo}`)
    const usage = { inputTokens: 900, outputTokens: 100 }
    db.exec(`
      INSERT INTO chats (id, title, title_source, provider_id, model_id, created_at, updated_at)
        VALUES ('c1', 'Hi', 'auto', 'anthropic', 'claude-test', 1, 1);
      INSERT INTO messages (id, chat_id, position, role, content, provider_id, model_id, status, usage, created_at, updated_at)
        VALUES ('m1', 'c1', 0, 'user', 'hi', NULL, NULL, 'complete', NULL, 1, 1),
               ('m2', 'c1', 1, 'assistant', 'hello', 'anthropic', 'claude-test', 'complete', '${JSON.stringify(usage)}', 2, 2);
    `)
    db.close()

    const after = new SqliteChatStore(path)
    expect(await after.listUsage(0)).toEqual([expect.objectContaining({ chatId: 'c1', kind: 'reply', model, usage })])
    after.close()
  })
})

describe('toFtsQuery', () => {
  it('quotes words and drops punctuation', () => {
    expect(toFtsQuery('foo ba')).toBe('"foo"* "ba"*')
    expect(toFtsQuery('"); DROP')).toBe('"DROP"*')
    expect(toFtsQuery('!!')).toBeNull()
  })
})
