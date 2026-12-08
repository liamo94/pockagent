import { describe, expect, it } from 'vitest'
import { commandContext, currentPersona, newChatStart, type CommandState } from './command-context'
import { DEFAULT_SETTINGS } from './settings'
import type { Chat, Message, Persona, ProviderInfo } from './types'

const chat = (id: string, archivedAt: number | null = null): Chat =>
  ({ id, title: id, archivedAt, model: { providerId: 'anthropic', modelId: 'opus' } }) as Chat
const message = (id: string, role: Message['role'], text: string, status: Message['status'] = 'complete'): Message =>
  ({ id, role, status, parts: text ? [{ type: 'text', text }] : [] }) as Message

const anthropic = {
  id: 'anthropic',
  name: 'Anthropic',
  connected: true,
  models: [{ providerId: 'anthropic', modelId: 'opus', name: 'Claude Opus' }],
} as ProviderInfo

const base: CommandState = {
  view: 'chat',
  chats: [chat('c1'), chat('c2'), chat('c3', 1)],
  currentChatId: 'c1',
  messages: { c1: [message('m1', 'user', 'hi'), message('m2', 'assistant', 'hello')] },
  statuses: {},
  selectedMessageId: null,
  draftModel: null,
  draftSystemPrompt: null,
  draftReasoning: null,
  draftPersonaId: undefined,
  personas: [],
  defaultModel: null,
  providers: [anthropic],
  settings: null,
  expanded: false,
  pinned: false,
  sidebarHidden: false,
  deletedChat: null,
  prompts: [],
  drafts: {},
}

describe('commandContext', () => {
  it('describes the open chat and its model', () => {
    const ctx = commandContext(base)
    expect(ctx.chat?.id).toBe('c1')
    expect(ctx.lastReply).toBe('hello')
    expect(ctx.providerName).toBe('Anthropic')
    expect(ctx.modelName).toBe('Claude Opus')
  })

  it('has no chat while Settings covers it', () => {
    const ctx = commandContext({ ...base, view: 'settings', selectedMessageId: 'm1' })
    expect(ctx.chat).toBeNull()
    expect(ctx.messages).toEqual([])
    expect(ctx.lastReply).toBeNull()
    expect(ctx.messageSelected).toBe(false)
    // The provider and model are the chat's too, so ⌘K can't change them behind Settings.
    expect(ctx.providerName).toBeNull()
    expect(ctx.modelName).toBeNull()
  })

  it('gives the same empty list each time, so the UI can tell nothing changed', () => {
    const settings = { ...base, view: 'settings' as const }
    expect(commandContext(settings).messages).toBe(commandContext(settings).messages)
  })

  it("doesn't offer an older reply when the latest has no text", () => {
    const failed = message('m4', 'assistant', '', 'error')
    const messages = { c1: [...base.messages.c1!, message('m3', 'user', 'again'), failed] }
    expect(commandContext({ ...base, messages }).lastReply).toBeNull()
  })

  it("doesn't offer an older reply while your latest message waits for one", () => {
    const messages = { c1: [...base.messages.c1!, message('m3', 'user', 'again')] }
    expect(commandContext({ ...base, messages }).lastReply).toBeNull()
    // A summary is skipped over: it's neither your message nor a reply.
    const summarised = { c1: [...base.messages.c1!, message('s1', 'summary', 'so far')] }
    expect(commandContext({ ...base, messages: summarised }).lastReply).toBe('hello')
  })

  it('finds unread and running chats, counting only chats in the list', () => {
    const ctx = commandContext({
      ...base,
      statuses: {
        c1: { type: 'unread' },
        c2: { type: 'unread' },
        c3: { type: 'replying' },
        gone: { type: 'replying' },
      },
    })
    expect(ctx.nextUnreadChatId).toBe('c2')
    expect(ctx.runningChats).toBe(1)
  })

  it('names the model picked for a new chat', () => {
    const ctx = commandContext({
      ...base,
      currentChatId: null,
      draftModel: { providerId: 'anthropic', modelId: 'haiku' },
    })
    expect(ctx.chat).toBeNull()
    expect(ctx.modelName).toBe('haiku')
  })
})

describe('newChatStart', () => {
  const editor = {
    id: 'p1',
    name: 'Editor',
    systemPrompt: 'You edit.',
    model: { providerId: 'anthropic', modelId: 'opus' },
    reasoning: 'high',
  } as Persona
  const fresh: CommandState = {
    ...base,
    currentChatId: null,
    personas: [editor],
    settings: { ...DEFAULT_SETTINGS, newChatPersona: 'p1' },
  }

  it('starts from Settings’ persona until you pick', () => {
    expect(newChatStart(fresh)).toEqual({
      model: editor.model,
      systemPrompt: 'You edit.',
      reasoning: 'high',
      personaId: 'p1',
    })
    expect(currentPersona(fresh)?.name).toBe('Editor')
    expect(commandContext(fresh).personaName).toBe('Editor')
  })

  it('lets what you pick win, and keeps the persona for the rest', () => {
    const picked = {
      ...fresh,
      draftModel: { providerId: 'anthropic', modelId: 'haiku' },
      draftReasoning: 'low' as const,
    }
    expect(newChatStart(picked)).toMatchObject({ model: picked.draftModel, reasoning: 'low', personaId: 'p1' })
  })

  it('starts with none once you pick none, or Settings’ persona is gone', () => {
    expect(newChatStart({ ...fresh, draftPersonaId: null })).toEqual({
      model: null,
      systemPrompt: null,
      reasoning: null,
      personaId: null,
    })
    expect(newChatStart({ ...fresh, personas: [] }).personaId).toBeNull()
  })

  it('shows the open chat’s persona, not the new chat’s', () => {
    const chats = [{ ...chat('c1'), personaId: null }]
    expect(currentPersona({ ...fresh, chats, currentChatId: 'c1' })).toBeNull()
  })
})
