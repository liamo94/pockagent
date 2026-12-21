import { describe, expect, it } from 'vitest'
import type { AttachmentInput, Chat, NewChat } from '@shared/types'
import { chatTools, MAX_READ, type ChatToolDeps } from './chat-tools'

const chat = (patch: Partial<Chat> & { id: string }): Chat =>
  ({
    title: 'Chat',
    model: { providerId: 'anthropic', modelId: 'claude-sonnet-5-5' },
    archivedAt: null,
    deletedAt: null,
    lastActiveAt: 0,
    systemPrompt: null,
    reasoning: 'medium',
    personaId: null,
    folder: null,
    webSearch: null,
    worksInFolder: true,
    harnessMode: null,
    task: false,
    temporary: false,
    ...patch,
  }) as Chat

const tripChat = chat({
  id: 'here',
  title: 'Trip planning',
  folder: '/dev/trip',
  webSearch: true,
  tools: { code: false },
  mcpOff: ['github'],
})

function setup(here: Chat = tripChat) {
  const chats = new Map<string, Chat>([
    [here.id, here],
    ['lisbon', chat({ id: 'lisbon', title: 'Lisbon in spring', lastActiveAt: Date.UTC(2026, 11, 20) })],
    ['old', chat({ id: 'old', title: 'Old and done', archivedAt: 1, lastActiveAt: Date.UTC(2026, 11, 21) })],
  ])
  const started: { text: string; start: NewChat; files: AttachmentInput[] }[] = []
  const deps: ChatToolDeps = {
    getChat: async (id) => chats.get(id) ?? null,
    listChats: async () => [...chats.values()],
    search: async () => [
      {
        chatId: 'lisbon',
        title: 'Lisbon in spring',
        snippet: 'the [[tram]] up the hill',
        messageId: 'm1',
        lastActiveAt: Date.UTC(2026, 11, 20),
        archived: false,
      },
      { chatId: 'here', title: 'Trip planning', snippet: null, messageId: null, lastActiveAt: 0, archived: false },
    ],
    setArchived: async (id, archived) => void chats.set(id, { ...chats.get(id)!, archivedAt: archived ? 5 : null }),
    setTitle: async (id, title) => void chats.set(id, { ...chats.get(id)!, title }),
    summarise: async (id) => `Summary of ${id}.`,
    fullText: async () => 'x'.repeat(MAX_READ + 10),
    startTask: async (text, start, files) => {
      started.push({ text, start, files })
      chats.set('new', chat({ id: 'new', title: 'New chat', task: true }))
      return 'new'
    },
  }
  const tools = Object.fromEntries(chatTools(here, deps).map((t) => [t.name, t]))
  const run = (name: string, input: unknown) => tools[name]!.execute(input, { signal: new AbortController().signal })
  return { tools, run, started, chats }
}

describe('the tools for your chats', () => {
  it('starts a chat from this one in the background, with its summary and as this chat is set up', async () => {
    const { run, started, chats } = setup()
    const out = await run('start_chat', { message: '  Book the hotels we listed.  ', title: 'Hotels' })
    expect(out).toEqual({ action: 'started', chatId: 'new', title: 'Hotels' })
    expect(started).toHaveLength(1)
    expect(started[0]!.text).toBe('Book the hotels we listed.')
    expect(started[0]!.start).toMatchObject({ folder: '/dev/trip', webSearch: true, reasoning: 'medium' })
    expect(started[0]!.start).toMatchObject({ tools: { code: false }, mcpOff: ['github'] })
    const [linked] = started[0]!.files
    expect(linked).toMatchObject({ kind: 'chat', chat: { chatId: 'here', title: 'Trip planning', form: 'summary' } })
    expect(new TextDecoder().decode(linked!.data)).toBe('Summary of here.')
    expect(chats.get('new')!.title).toBe('Hotels')
  })

  it('needs something for the new chat to do', async () => {
    await expect(setup().run('start_chat', { message: '  ' })).rejects.toThrow(/what the new chat should do/)
  })

  it('doesn’t let a chat started in the background start another', () => {
    const { tools } = setup(chat({ id: 'here', task: true }))
    expect(Object.keys(tools)).toEqual(['mark_chat_done', 'find_chats', 'read_chat'])
  })

  it('marks this chat done, or another not done, and says which', async () => {
    const { run, chats } = setup()
    expect(await run('mark_chat_done', {})).toEqual({ action: 'done', chatId: 'here', title: 'Trip planning' })
    expect(chats.get('here')!.archivedAt).not.toBeNull()
    expect(await run('mark_chat_done', { chatId: 'old', done: false })).toEqual({
      action: 'not-done',
      chatId: 'old',
      title: 'Old and done',
    })
    expect(chats.get('old')!.archivedAt).toBeNull()
    await expect(run('mark_chat_done', { chatId: 'nope' })).rejects.toThrow(/no chat with the ID nope/)
  })

  it('finds other chats, without this one or the search’s marks', async () => {
    const { run } = setup()
    expect(await run('find_chats', { query: 'tram' })).toEqual([
      { id: 'lisbon', title: 'Lisbon in spring', lastUsed: '2026-12-20', done: false, match: 'the tram up the hill' },
    ])
    // Empty: the latest chats that aren't done.
    expect(await run('find_chats', { query: '' })).toEqual([
      { id: 'lisbon', title: 'Lisbon in spring', lastUsed: '2026-12-20', done: false },
    ])
  })

  it('reads a chat’s summary, or all of it cut short, as outside text', async () => {
    const { tools, run } = setup()
    expect(await run('read_chat', { chatId: 'lisbon' })).toBe('“Lisbon in spring”, summarised:\n\nSummary of lisbon.')
    const full = (await run('read_chat', { chatId: 'lisbon', form: 'full' })) as string
    expect(full.startsWith('x'.repeat(MAX_READ))).toBe(true)
    expect(full).toMatch(/The chat goes on/)
    expect(tools.read_chat!.readsOutside).toBe(true)
  })

  it('goes without asking, but asks after outside text before changing anything', () => {
    const { tools } = setup()
    for (const tool of Object.values(tools)) expect(tool.needsApproval).toBe(false)
    expect(tools.start_chat!.asksAfterOutside).toBe(true)
    expect(tools.mark_chat_done!.asksAfterOutside).toBe(true)
    expect(tools.find_chats!.asksAfterOutside).toBeFalsy()
    // A search's matches are other chats' text; the latest chats are only titles.
    const reads = tools.find_chats!.readsOutside as (input: { query: string }) => boolean
    expect(reads({ query: 'tram' })).toBe(true)
    expect(reads({ query: ' ' })).toBe(false)
  })
})
