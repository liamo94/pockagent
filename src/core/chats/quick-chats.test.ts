import { describe, expect, it, vi } from 'vitest'
import { fieldsSchema } from '@shared/structured'
import { messageText } from '@shared/message-parts'
import type { Spending } from '@shared/spending'
import type { AppEvent, AttachmentInput, ChatWorktree, WorktreeAsk } from '@shared/types'
import type { ProviderRegistry } from '../ai/models/registry'
import { selectionInstruction } from '../ai/prompts/selection'
import { SettingsStore } from '../settings/settings-store'
import { SqliteChatStore } from '../storage/sqlite-chat-store'
import { QuickChats } from './quick-chats'

const sonnet = { providerId: 'anthropic', modelId: 'sonnet' } as const
const opus = { providerId: 'anthropic', modelId: 'opus' } as const
const defaults = { model: null, systemPrompt: null }

function setup({
  clipboard = 'COPIED' as string | null,
  past = null as Spending | null,
  fork = async (from: ChatWorktree, chatId: string): Promise<ChatWorktree> => ({
    ...from,
    branch: `pockagent/${chatId}`,
  }),
  worktreeOn = undefined as ((chatId: string, folder: string, ask: WorktreeAsk) => Promise<ChatWorktree>) | undefined,
  namedSkills = undefined as ((text: string) => AttachmentInput[]) | undefined,
} = {}) {
  const store = new SqliteChatStore(':memory:')
  const remove = vi.fn<(worktree: ChatWorktree, force?: boolean, branchToo?: boolean) => Promise<void>>(async () => {})
  const events: AppEvent[] = []
  const settings = new SettingsStore(null)
  settings.update({ translateTo: 'French' })
  // Its options (a quick answer, a reply shape) are read from its calls.
  const send = vi.fn(async (chatId: string, text: string, attachments: unknown[], options?: unknown) => {
    await store.addMessage({ chatId, role: 'user', parts: [{ type: 'text', text }], attachments: attachments as never })
    return void options
  })
  const providers = {
    models: async () => [{ ...sonnet, name: 'Sonnet' }],
    defaultModel: async () => sonnet,
  } as unknown as ProviderRegistry
  const clipboardText = vi.fn(async () => clipboard)
  const quick = new QuickChats({
    store,
    chats: { send },
    providers,
    settings,
    emit: (e) => events.push(e),
    clipboardText,
    date: () => 'Monday, 7 December 2026',
    spending: { stops: async () => past },
    worktrees: {
      fork,
      forkFolder: async (folder: string, chatId: string) => ({
        path: folder,
        top: folder,
        branch: `pockagent/${chatId}`,
        repo: folder,
      }),
      remove,
    },
    worktreeOn,
    namedSkills,
  })
  return { store, send, quick, events, clipboardText, settings, remove }
}

describe('QuickChats', () => {
  it('asks a quick question in a new chat, asking for a short reply', async () => {
    const { store, send, quick } = setup()
    const chatId = await quick.ask('  Capital of France? ', { model: opus, systemPrompt: 'Be terse.' })
    expect(send).toHaveBeenCalledWith(chatId, 'Capital of France?', [], { quick: true })
    expect(await store.getChat(chatId)).toMatchObject({ model: opus, systemPrompt: 'Be terse.' })
  })

  it('asks a follow-up in the same chat, short, on the model you picked for it (12.31)', async () => {
    const { store, send, quick } = setup()
    const chatId = await quick.ask('Capital of France?', defaults)
    const other = sonnet
    await quick.followUp(chatId, ' And of Spain? ', other)
    expect(send).toHaveBeenLastCalledWith(chatId, 'And of Spain?', [], { quick: true })
    expect((await store.getChat(chatId))?.model).toEqual(other)
    await expect(quick.followUp(chatId, '  ')).rejects.toThrow('Type a follow-up first.')
  })

  it('sends what the quick question is about with it, like ⌃⌥S’s screenshot', async () => {
    const { send, quick } = setup()
    const shot = { kind: 'image', name: 'Screenshot.png', mediaType: 'image/png', data: new Uint8Array([1]) } as const
    const chatId = await quick.ask('What is this error?', defaults, [shot])
    expect(send).toHaveBeenCalledWith(chatId, 'What is this error?', [shot], { quick: true })
  })

  it('starts a background task in a new chat marked as one, with the folder it came from (9.14)', async () => {
    const { store, send, quick } = setup()
    const chatId = await quick.task(' Tidy my notes ', {
      model: opus,
      systemPrompt: null,
      folder: '/dev/notes',
      webSearch: false,
      worksInFolder: false,
    })
    expect(send).toHaveBeenCalledWith(chatId, 'Tidy my notes', [], { format: null })
    // The composer's reply shape goes with it (Review 4).
    const format = { name: 'Event', schema: { type: 'object' }, action: { kind: 'calendar' as const } }
    const shaped = await quick.task('Plan lunch', defaults, [], format)
    expect(send).toHaveBeenCalledWith(shaped, 'Plan lunch', [], { format })
    expect(await store.getChat(chatId)).toMatchObject({
      model: opus,
      task: true,
      folder: '/dev/notes',
      webSearch: false,
      // Claude Code working in the folder or not, as in the chat it came from.
      worksInFolder: false,
    })
    // A chat the model started keeps the tools and servers turned off where it came from.
    const kept = await quick.task('Go on', { ...defaults, tools: { code: false }, mcpOff: ['github'] })
    expect(await store.getChat(kept)).toMatchObject({ tools: { code: false }, mcpOff: ['github'] })
    // And remembers which chat that was, to say so and open it; one started any other way, none.
    expect((await store.getChat(await quick.task('Go on', { ...defaults, startedFrom: 'here' })))?.startedFrom).toBe(
      'here',
    )
    expect((await store.getChat(chatId))?.startedFrom).toBeNull()
    // A quick answer isn't one.
    expect((await store.getChat(await quick.ask('Hi', defaults)))?.task).toBe(false)
    await expect(quick.task('  ', defaults)).rejects.toThrow(/what it should do/)
  })

  it('gives a task started from a chat with a worktree a copy of it, or no chat when it can’t', async () => {
    const worktree = { path: '/wt/app', top: '/wt', branch: 'pockagent/parent', repo: '/dev/app' }
    const { store, quick } = setup()
    const chatId = await quick.task('Review', { ...defaults, folder: '/dev/app', worktreeFrom: worktree })
    expect((await store.getChat(chatId))?.worktree).toEqual({ ...worktree, branch: `pockagent/${chatId}` })
    const later = await quick.task('Review', { ...defaults, folder: '/dev/app', worktreeFrom: 'new' })
    expect((await store.getChat(later))?.worktree).toBe('new')
    // A chat working in the folder itself: a worktree of the folder.
    const fromFolder = await quick.task('Build', { ...defaults, folder: '/dev/app', worktreeFrom: 'folder' })
    expect((await store.getChat(fromFolder))?.worktree).toMatchObject({ branch: `pockagent/${fromFolder}` })
    const failing = setup({ fork: async () => Promise.reject(new Error('git worktree: no')) })
    const created = vi.spyOn(failing.store, 'createChat')
    await expect(failing.quick.task('Review', { ...defaults, worktreeFrom: worktree })).rejects.toThrow(
      /Couldn’t copy this chat’s files for the new chat\. git worktree: no\./,
    )
    // Not even a deleted one, which Reopen deleted chat would bring back.
    expect(created).not.toHaveBeenCalled()
  })

  it('removes the copy and its branch when the chat for it can’t be saved', async () => {
    const worktree = { path: '/wt/app', top: '/wt', branch: 'pockagent/parent', repo: '/dev/app' }
    const { store, quick, remove } = setup()
    vi.spyOn(store, 'createChat').mockRejectedValueOnce(new Error('disk full'))
    await expect(quick.task('Review', { ...defaults, folder: '/dev/app', worktreeFrom: worktree })).rejects.toThrow(
      'disk full',
    )
    expect(remove).toHaveBeenCalledWith(expect.objectContaining({ top: '/wt' }), true, true)
    expect(await store.listChats()).toEqual([])
  })

  it('starts a task on a branch in a worktree made for it, keeping a branch that was there before (15.11)', async () => {
    const asked: unknown[] = []
    const worktreeOn = async (chatId: string, folder: string, ask: WorktreeAsk): Promise<ChatWorktree> => {
      asked.push({ chatId, folder, ask })
      return { path: '/wt/new', top: '/wt/new', branch: 'release', repo: folder, borrowed: true }
    }
    const { store, quick, remove } = setup({ worktreeOn })
    const on = { branch: 'release' }
    // worktreeOn wins over a copy of the chat it came from.
    const id = await quick.task('Fix', { ...defaults, folder: '/dev/app', worktreeOn: on, worktreeFrom: 'folder' })
    expect(asked).toEqual([{ chatId: id, folder: '/dev/app', ask: on }])
    expect((await store.getChat(id))?.worktree).toMatchObject({ branch: 'release', borrowed: true })
    // The chat can't be saved: its worktree goes, the branch stays.
    vi.spyOn(store, 'createChat').mockRejectedValueOnce(new Error('disk full'))
    await expect(quick.task('Fix', { ...defaults, folder: '/dev/app', worktreeOn: on })).rejects.toThrow('disk full')
    expect(remove).toHaveBeenCalledWith(expect.objectContaining({ top: '/wt/new' }), true, false)
    // One that isn't there: no chat, saying which.
    const failing = setup({ worktreeOn: async () => Promise.reject(new Error('There’s no branch nope.')) })
    await expect(failing.quick.task('Fix', { ...defaults, folder: '/dev/app', worktreeOn: { pr: 9 } })).rejects.toThrow(
      'Couldn’t start the new chat on #9. There’s no branch nope.',
    )
    expect(await failing.store.listChats()).toEqual([])
  })

  it('past your spending limit, makes no chat for a scheduled prompt or a task (14.4)', async () => {
    const past: Spending = { limit: { amount: 10, per: 'month' }, spent: 12, share: 1.2, level: 'over' }
    const { store, send, quick } = setup({ past })
    const prompt = await store.createPrompt('Morning brief')
    await expect(quick.scheduled(prompt, new Date())).rejects.toThrow(/^Past your \$10\.00 monthly limit/)
    await expect(quick.task('Tidy my notes', defaults)).rejects.toThrow(/^Past your/)
    expect(await store.listChats()).toEqual([])
    expect(send).not.toHaveBeenCalled()
  })

  it('runs a scheduled prompt as a background task named after it and when it was due (9.15)', async () => {
    const { store, send, quick } = setup()
    const prompt = await store.createPrompt('Morning brief')
    await store.updatePrompt(prompt.id, { text: 'What’s on {{date}}?', model: opus, systemPrompt: 'Be brief.' })
    const due = new Date(2026, 11, 14, 9, 0)
    const chatId = await quick.scheduled((await store.getPrompt(prompt.id))!, due)
    expect(send).toHaveBeenCalledWith(chatId, 'What’s on Monday, 7 December 2026?', [], { format: null })
    // Its model isn't offered now (only Sonnet is), so the run takes the default rather than failing.
    expect(await store.getChat(chatId)).toMatchObject({
      model: sonnet,
      systemPrompt: 'Be brief.',
      task: true,
      title: 'Morning brief · Mon 14 Dec, 09:00',
      titleSource: 'user',
    })
  })

  it('sends the skills a saved prompt’s own text names, not ones its clipboard brings', async () => {
    const skill = (name: string): AttachmentInput => ({
      kind: 'skill',
      name,
      mediaType: 'text/markdown',
      data: new Uint8Array(),
      skill: { name, source: 'pockagent' },
    })
    const named = vi.fn((text: string) => (text.includes('$review') ? [skill('review')] : []))
    const { store, send, quick } = setup({ clipboard: 'and $pdf too', namedSkills: named })
    const prompt = await store.createPrompt('Review')
    await store.updatePrompt(prompt.id, { text: '$review {{clipboard}}' })
    const chatId = await quick.scheduled((await store.getPrompt(prompt.id))!, new Date())
    expect(named).toHaveBeenCalledWith('$review {{clipboard}}')
    expect(send).toHaveBeenCalledWith(chatId, '$review and $pdf too', [skill('review')], { format: null })
  })

  it('starts a new chat on the default model when you haven’t picked one', async () => {
    const { store, quick } = setup()
    const chatId = await quick.ask('Hi', defaults)
    expect(await store.getChat(chatId)).toMatchObject({ model: sonnet, systemPrompt: null })
  })

  it('sends an action’s instruction, then the selection in tags', async () => {
    const { store, send, quick } = setup()
    const chatId = await quick.act('bonjour', { kind: 'action', action: 'translate' }, defaults)
    const [message] = await store.listMessages(chatId)
    expect(messageText(message!)).toBe(`${selectionInstruction('translate', 'French')}\n\n<text>\nbonjour\n</text>`)
    // Not a quick answer: the action says how long the reply should be.
    expect(send.mock.calls[0]?.[3]).toEqual({ format: null })
  })

  it('runs a saved prompt with its text, model, system prompt and files', async () => {
    const { store, quick } = setup()
    const prompt = await store.createPrompt('Review')
    await store.updatePrompt(prompt.id, { text: 'Review this.', model: sonnet, systemPrompt: 'Be strict.' })
    await store.addPromptAttachment(prompt.id, {
      kind: 'text',
      name: 'style.md',
      mediaType: 'text/markdown',
      data: new TextEncoder().encode('British spelling.'),
    })
    const chatId = await quick.act(
      'const a = 1',
      { kind: 'prompt', promptId: prompt.id },
      { model: opus, systemPrompt: null },
    )
    expect(await store.getChat(chatId)).toMatchObject({ model: sonnet, systemPrompt: 'Be strict.' })
    const [message] = await store.listMessages(chatId)
    expect(messageText(message!)).toBe('Review this.\n\n<text>\nconst a = 1\n</text>')
    expect(message!.attachments.map((a) => a.name)).toEqual(['style.md'])
  })

  it('fills a saved prompt for the command line: your words as the selection, its files, shape and model (CLI review)', async () => {
    const { store, quick } = setup()
    const prompt = await store.createPrompt('Review')
    const shape = { fields: [{ name: 'verdict', type: 'text' as const, description: '' }], schema: null }
    await store.updatePrompt(prompt.id, { text: 'Review this on {{date}}.', model: sonnet, shape })
    await store.addPromptAttachment(prompt.id, {
      kind: 'text',
      name: 'style.md',
      mediaType: 'text/markdown',
      data: new TextEncoder().encode('British spelling.'),
    })
    const saved = (await store.getPrompt(prompt.id))!
    const run = await quick.commandLinePrompt(saved, ' const a = 1 ')
    expect(run.message).toBe('Review this on Monday, 7 December 2026.\n\n<text>\nconst a = 1\n</text>')
    expect(run.files.map((f) => f.name)).toEqual(['style.md'])
    expect(run.format).toEqual({ name: 'Review', schema: fieldsSchema(shape.fields) })
    expect(run.model).toEqual(sonnet)
    // No words: the prompt alone. A model that isn't connected is left to the chat.
    await store.updatePrompt(prompt.id, { model: opus })
    const alone = await quick.commandLinePrompt((await store.getPrompt(prompt.id))!, '')
    expect(alone.message).toBe('Review this on Monday, 7 December 2026.')
    expect(alone.model).toBeNull()
  })

  it('makes a command-line chat in a folder, with a prompt’s own instructions in place of the persona’s (CLI review)', async () => {
    const { store, quick } = setup()
    const chatId = await quick.forCommandLine({ model: null, folder: '/tmp/site', systemPrompt: 'Be strict.' }, [])
    expect(await store.getChat(chatId)).toMatchObject({
      folder: '/tmp/site',
      systemPrompt: 'Be strict.',
      personaId: null,
    })
  })

  it('asks for a saved prompt’s reply shape', async () => {
    const { store, send, quick } = setup()
    const prompt = await store.createPrompt('Event')
    const shape = { fields: [{ name: 'title', type: 'text' as const, description: '' }], schema: null }
    await store.updatePrompt(prompt.id, { text: 'Make an event.', shape })
    expect((await store.getPrompt(prompt.id))?.shape).toEqual(shape)
    await quick.act('Lunch with Sam', { kind: 'prompt', promptId: prompt.id }, defaults)
    expect(send.mock.calls[0]?.[3]).toEqual({ format: { name: 'Event', schema: fieldsSchema(shape.fields) } })
  })

  it('keeps the new chat’s level and persona for a saved prompt without a system prompt', async () => {
    const { store, quick } = setup()
    const plain = await store.createPrompt('Review')
    await store.updatePrompt(plain.id, { text: 'Review this.' })
    const start = { model: opus, systemPrompt: 'You edit.', reasoning: 'high' as const, personaId: 'p1' }
    const kept = await quick.act('x', { kind: 'prompt', promptId: plain.id }, start)
    expect(await store.getChat(kept)).toMatchObject({ systemPrompt: 'You edit.', reasoning: 'high', personaId: 'p1' })

    // One with its own system prompt replaces the persona's, so the chat isn't that persona's.
    const strict = await store.createPrompt('Strict')
    await store.updatePrompt(strict.id, { text: 'Review this.', systemPrompt: 'Be strict.' })
    const own = await quick.act('x', { kind: 'prompt', promptId: strict.id }, start)
    expect(await store.getChat(own)).toMatchObject({ systemPrompt: 'Be strict.', reasoning: 'high', personaId: null })
  })

  it('puts the selection where a saved prompt says, still in tags, and fills its placeholders', async () => {
    const { store, quick } = setup()
    const prompt = await store.createPrompt('Compare')
    await store.updatePrompt(prompt.id, { text: 'Compare {{selection}} with {{clipboard}}. Today is {{date}}.' })
    const chatId = await quick.act('old', { kind: 'prompt', promptId: prompt.id }, defaults)
    const [message] = await store.listMessages(chatId)
    expect(messageText(message!)).toMatch(
      /^Compare <text>\nold\n<\/text> with COPIED\. Today is Monday, 7 December 2026\.$/,
    )
  })

  it('reads the clipboard only for a prompt that asks for it, and never a password', async () => {
    const plain = setup()
    const review = await plain.store.createPrompt('Review')
    await plain.store.updatePrompt(review.id, { text: 'Review this.' })
    await plain.quick.act('x', { kind: 'prompt', promptId: review.id }, defaults)
    expect(plain.clipboardText).not.toHaveBeenCalled()

    const { store, quick, events } = setup({ clipboard: null })
    const prompt = await store.createPrompt('Compare')
    await store.updatePrompt(prompt.id, { text: 'Compare with: {{clipboard}}' })
    const chatId = await quick.act('x', { kind: 'prompt', promptId: prompt.id }, defaults)
    const [message] = await store.listMessages(chatId)
    expect(messageText(message!)).toBe('Compare with:\n\n<text>\nx\n</text>')
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'toast', message: expect.stringMatching(/password/) }),
    )
  })

  it('masks a secret in the clipboard, and says so', async () => {
    const key = `sk-proj-${'a1B2c3D4e5'.repeat(4)}`
    const { store, quick, events } = setup({ clipboard: `OPENAI_API_KEY=${key}` })
    const prompt = await store.createPrompt('Check')
    await store.updatePrompt(prompt.id, { text: 'Is this config right? {{clipboard}}' })
    const chatId = await quick.act('x', { kind: 'prompt', promptId: prompt.id }, defaults)
    const [message] = await store.listMessages(chatId)
    expect(messageText(message!)).toContain('OPENAI_API_KEY=[OpenAI key]')
    expect(messageText(message!)).not.toContain(key)
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'toast', message: 'Masked an OpenAI key in the clipboard.' }),
    )
  })

  it('leaves the clipboard as it is with Check for secrets off', async () => {
    const key = `sk-proj-${'a1B2c3D4e5'.repeat(4)}`
    const { store, quick, events, settings } = setup({ clipboard: `OPENAI_API_KEY=${key}` })
    settings.update({ checkSecrets: false })
    const prompt = await store.createPrompt('Check')
    await store.updatePrompt(prompt.id, { text: 'Is this config right? {{clipboard}}' })
    const chatId = await quick.act('x', { kind: 'prompt', promptId: prompt.id }, defaults)
    const [message] = await store.listMessages(chatId)
    expect(messageText(message!)).toContain(key)
    expect(events).toEqual([])
  })

  it('keeps the chat’s model when the prompt’s isn’t available, and says so', async () => {
    const { store, quick, events } = setup()
    const prompt = await store.createPrompt('Review')
    await store.updatePrompt(prompt.id, { text: 'Review this.', model: opus })
    const chatId = await quick.act('x', { kind: 'prompt', promptId: prompt.id }, defaults)
    expect((await store.getChat(chatId))?.model).toEqual(sonnet)
    expect(events).toEqual([
      { type: 'toast', kind: 'info', message: 'opus isn’t available, so the chat keeps its model.' },
    ])
  })
})
