import type { CarryOn } from './waiting'
import { describe, expect, it } from 'vitest'
import {
  commandContext,
  currentModelInfo,
  currentPersona,
  newChatStart,
  quickModelFor,
  quickStart,
  type CommandState,
} from './command-context'
import { NO_HISTORY } from './chat-history'
import { availableModel } from './model-ref'
import { levelToSend } from './reasoning'
import { DEFAULT_SETTINGS } from './settings'
import type { AppRef, Chat, Message, ModelInfo, Persona, ProviderInfo } from './types'

const chat = (id: string, archivedAt: number | null = null): Chat =>
  ({
    id,
    title: id,
    archivedAt,
    pinned: null,
    tags: [] as string[],
    folder: null,
    model: { providerId: 'anthropic', modelId: 'opus' },
  }) as Chat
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
  draftPreviousModel: null,
  draftFolder: null,
  draftWebSearch: null,
  linkedFrom: {},
  draftSystemPrompt: null,
  draftReasoning: null,
  draftPersonaId: undefined,
  personas: [],
  projects: [],
  chatFilter: null,
  chatHistory: NO_HISTORY,
  pins: {},
  defaultModel: null,
  providers: [anthropic],
  models: anthropic.models,
  settings: null,
  expanded: false,
  pinned: false,
  sidebarHidden: false,
  sidebarModal: false,
  deletedChat: null,
  prompts: [],
  drafts: {},
  alongside: {},
  queued: {},
  selection: null,
}

describe('commandContext', () => {
  it('describes the open chat and its model', () => {
    const ctx = commandContext(base)
    expect(ctx.chat?.id).toBe('c1')
    expect(ctx.lastReply).toBe('hello')
    expect(ctx.providerName).toBe('Anthropic')
    expect(ctx.modelName).toBe('Claude Opus')
  })

  it('says which harness works in the project: Claude Code or Codex with the hammer on', () => {
    const at = (providerId: string, worksInFolder: boolean, folder: string | null = '/dev/app'): CommandState => ({
      ...base,
      chats: [{ ...chat('c1'), model: { providerId, modelId: 'm' }, folder, worksInFolder }],
    })
    expect(commandContext(at('claude-code', true)).harness).toBe('claude-code')
    expect(commandContext(at('codex', true)).harness).toBe('codex')
    expect(commandContext(at('codex', false)).harness).toBeNull()
    expect(commandContext(at('codex', true, null)).harness).toBeNull()
    expect(commandContext(at('anthropic', true)).harness).toBeNull()
    // A new chat's, from what it's set to start with.
    const draft = {
      ...base,
      currentChatId: null,
      draftFolder: '/dev/app',
      draftModel: { providerId: 'codex', modelId: 'm' },
    }
    expect(commandContext(draft).harness).toBe('codex')
    expect(commandContext({ ...draft, draftWorksInFolder: false }).harness).toBeNull()
  })

  it('finds a chat’s model the pickers leave out (7.24)', () => {
    const routed = { providerId: 'openrouter', modelId: 'anthropic/claude-haiku-5.5' } as const
    const openrouter = { id: 'openrouter', name: 'OpenRouter', connected: true, models: [] } as unknown as ProviderInfo
    const unticked = { ...routed, name: 'Claude Haiku 5.5', price: { input: 0.1, output: 0.5 } } as ModelInfo
    const s = {
      ...base,
      chats: [{ ...chat('c1'), model: routed }],
      providers: [anthropic, openrouter],
      models: [...anthropic.models, unticked],
    }
    expect(commandContext(s).modelName).toBe('Claude Haiku 5.5')
    expect(currentModelInfo(s)).toBe(unticked)
  })

  it('offers the chat’s previous model while its provider is connected and has it', () => {
    const sonnet = { providerId: 'anthropic', modelId: 'sonnet', name: 'Claude Sonnet' } as ModelInfo
    const models = [...anthropic.models, sonnet]
    const withPrevious = (previousModel: Chat['previousModel']): CommandState => ({
      ...base,
      models,
      chats: [{ ...chat('c1'), previousModel }],
    })
    expect(commandContext(withPrevious(sonnet)).previousModel).toBe(sonnet)
    expect(commandContext(withPrevious(null)).previousModel).toBeNull()
    expect(commandContext(withPrevious({ providerId: 'anthropic', modelId: 'gone' })).previousModel).toBeNull()
    // The same as the current one (switched back by hand) has nothing to swap to.
    expect(commandContext(withPrevious({ providerId: 'anthropic', modelId: 'opus' })).previousModel).toBeNull()
    const disconnected = { ...withPrevious(sonnet), providers: [{ ...anthropic, connected: false }] }
    expect(commandContext(disconnected).previousModel).toBeNull()
    // A new chat uses the one picked before its draft's model.
    const draft = { ...base, models, currentChatId: null, draftModel: anthropic.models[0]!, draftPreviousModel: sonnet }
    expect(commandContext(draft).previousModel).toBe(sonnet)
  })

  it('says when the finished reply replaces text selected in another app', () => {
    const selection = { chatId: 'c1', replaces: true }
    expect(commandContext({ ...base, selection }).replacing).toBe(true)
    expect(commandContext({ ...base, selection: { ...selection, replaces: false } }).replacing).toBe(false)
    expect(commandContext({ ...base, selection: { ...selection, chatId: 'c2' } }).replacing).toBe(false)
    const running = {
      ...base,
      selection,
      messages: { c1: [message('m1', 'user', 'hi'), message('m2', 'assistant', 'hel', 'streaming')] },
    }
    expect(commandContext(running).replacing).toBe(false)
  })

  it('names the newest reply whose changes can still be reviewed or undone (/diff, /undo)', () => {
    const changed = (id: string, undone: boolean): Message => ({
      ...message(id, 'assistant', 'done'),
      parts: [{ type: 'changes', files: [], undone } as unknown as Message['parts'][number]],
    })
    const withChanges = (...list: Message[]) => commandContext({ ...base, messages: { c1: list } }).latestChanges
    expect(withChanges(message('m1', 'user', 'hi'), message('m2', 'assistant', 'hello'))).toBeNull()
    expect(withChanges(changed('m1', false), message('m2', 'user', 'more'))).toBe('m1')
    expect(withChanges(changed('m1', false), changed('m2', true))).toBeNull()
  })

  it('has the mode chip’s modes while it shows, and says when the composer has something in it', () => {
    expect(commandContext(base)).toMatchObject({ harnessModes: null, harnessMode: null, drafted: false })
    const ctx = commandContext({
      ...base,
      modeChip: { plain: true, mode: 'ask' },
      drafts: { c1: { text: ' ', attachments: [{}] } },
    })
    expect(ctx).toMatchObject({ harnessModes: ['ask', 'full'], harnessMode: 'ask', drafted: true })
    // The same array each time, for ⌘K's shallow comparison.
    expect(commandContext({ ...base, modeChip: { plain: true, mode: 'full' } }).harnessModes).toBe(ctx.harnessModes)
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

  it('offers to tell the model the app you came from only when its name is all it offers', () => {
    const app = { name: 'T3 Code', bundleId: 'com.t3tools.t3code' }
    const from = (cameFrom: CommandState['cameFrom'], more: Partial<CommandState> = {}): string | null =>
      commandContext({ ...base, cameFrom, ...more }).cameFromApp
    expect(from({ app })).toBe('T3 Code')
    // A tab or Finder's files are ⌘K's Attach from the app you came from, even before macOS lets pockagent read them.
    expect(from({ app, tab: { url: 'https://example.com', title: 'Example' } })).toBeNull()
    expect(from({ app, tab: 'ask' })).toBeNull()
    expect(from({ app, files: ['/tmp/a.txt'] })).toBeNull()
    expect(from(null)).toBeNull()
    expect(from({ app }, { settings: { ...DEFAULT_SETTINGS, cameFromChip: 'off' } })).toBeNull()
    expect(from({ app }, { view: 'settings' })).toBeNull()
  })

  it('offers what the app you came from has in ⌘K, as there is no chip for it', () => {
    const chrome = { name: 'Chrome', bundleId: 'com.google.Chrome' }
    const finder = { name: 'Finder', bundleId: 'com.apple.finder' }
    const offer = (cameFrom: CommandState['cameFrom'], more: Partial<CommandState> = {}) =>
      commandContext({ ...base, cameFrom, ...more }).cameFromOffer
    expect(offer({ app: chrome, tab: { url: 'https://example.com/a', title: 'Example' } })).toEqual({
      kind: 'tab',
      label: 'Attach Chrome’s tab: Example',
    })
    expect(offer({ app: chrome, tab: { url: 'https://example.com/a', title: '' } })?.label).toBe(
      'Attach Chrome’s tab: example.com',
    )
    expect(offer({ app: chrome, tab: 'ask' })?.label).toBe('Let pockagent read Chrome’s tab')
    expect(offer({ app: finder, files: ['/tmp/a.txt'] })).toEqual({ kind: 'files', label: 'Attach a.txt from Finder' })
    expect(offer({ app: finder, files: ['/tmp/a.txt', '/tmp/b'] })?.label).toBe('Attach 2 items selected in Finder')
    expect(offer({ app: finder, files: 'ask' })?.label).toBe('Let pockagent read Finder’s selection')
    // Only its name: that's Tell the model you came from instead.
    expect(offer({ app: chrome })).toBeNull()
    expect(offer({ app: chrome, tab: 'ask' }, { settings: { ...DEFAULT_SETTINGS, cameFromChip: 'off' } })).toBeNull()
    expect(offer({ app: chrome, tab: 'ask' }, { view: 'settings' })).toBeNull()
    // The same offer while the app is the same: ⌘K compares its context shallowly, and a new
    // object each time re-renders it forever.
    const cameFrom = { app: chrome, tab: 'ask' } as const
    expect(offer(cameFrom)).toBe(offer(cameFrom))
  })

  it('says when the chat on screen is temporary, sent yet or not', () => {
    const temporary = { ...chat('t1'), temporary: true }
    expect(commandContext({ ...base, chats: [...base.chats, temporary], currentChatId: 't1' }).temporary).toBe(true)
    expect(commandContext({ ...base, currentChatId: null, draftTemporary: true }).temporary).toBe(true)
    expect(commandContext({ ...base, currentChatId: null, draftTemporary: false }).temporary).toBe(false)
    // A new chat's switch is left over once a saved chat is open.
    expect(commandContext({ ...base, draftTemporary: true }).temporary).toBe(false)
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
    // The Running page's count takes in chats waiting on something outside (a timer, here).
    const waits: CarryOn = {
      id: 'w1',
      chatId: 'c1',
      askedAt: 1,
      then: 'Check again',
      said: 'In a minute',
      on: { kind: 'time', at: 2 },
    }
    expect(commandContext({ ...base, statuses: { c3: { type: 'replying' } }, carryOns: [waits] }).runningChats).toBe(2)
  })

  it('names the chats Back and Forward go to, passing over deleted ones (11.9)', () => {
    const chatHistory = { stops: ['c2', null, 'gone', 'c1', 'c3'], at: 3, stepping: false }
    const ctx = commandContext({ ...base, chatHistory })
    expect([ctx.backTo, ctx.forwardTo]).toEqual(['New chat', 'c3'])
    expect(commandContext({ ...base, chatHistory: { ...chatHistory, at: 1 } }).backTo).toBe('c2')
    expect(commandContext(base).backTo).toBeNull()
  })

  it('steps down and up the list the sidebar shows, stopping at the ends (11.6)', () => {
    const chats = [chat('c1'), chat('c2'), { ...chat('c3'), pinned: 0 }, chat('c4', 1)]
    const steps = (currentChatId: string | null, more: Partial<CommandState> = {}) => {
      const ctx = commandContext({ ...base, chats, currentChatId, ...more })
      return [ctx.chatAbove, ctx.chatBelow]
    }
    // Newest first, bookmarked c3 where it falls; archived c4 isn't in it.
    expect(steps('c1')).toEqual([null, 'c2'])
    expect(steps('c2')).toEqual(['c1', 'c3'])
    expect(steps('c3')).toEqual(['c2', null])
    // From a new or archived chat, down starts at the top.
    expect(steps(null)).toEqual([null, 'c1'])
    expect(steps('c4')).toEqual([null, 'c1'])
    // Within the sidebar's folder.
    const inMangle = chats.map((c) => (c.id === 'c1' || c.id === 'c2' ? { ...c, folder: '/dev/mangle' } : c))
    const filter = { kind: 'folder' as const, path: '/dev/mangle' }
    expect(steps('c1', { chats: inMangle, chatFilter: filter })).toEqual([null, 'c2'])
  })

  it('moves between the selected message’s branches, else the last one’s that has them', () => {
    const edited = { ...message('m1', 'user', 'hi'), branch: { at: 2, of: 2 } }
    const regenerated = { ...message('m2', 'assistant', 'hello'), branch: { at: 1, of: 3 } }
    const state = { ...base, messages: { c1: [edited, regenerated, message('m3', 'user', 'more')] } }
    expect(commandContext(state).branched).toBe(regenerated)
    expect(commandContext({ ...state, selectedMessageId: 'm1' }).branched).toBe(edited)
    expect(commandContext(base).branched).toBeNull()

    // Two replies side by side are columns, not versions to flip, until one is kept.
    const a = { ...message('m4', 'assistant', 'A'), branch: { at: 1, of: 2 }, comparedWith: 'm5' }
    const b = { ...message('m5', 'assistant', 'B'), branch: { at: 2, of: 2 }, comparedWith: 'm4' }
    const pair = { ...base, messages: { c1: [edited, message('m3', 'user', 'more'), a, b] } }
    expect(commandContext(pair).branched).toBe(edited)
    expect(commandContext({ ...pair, selectedMessageId: 'm5' }).branched).toBe(edited)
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
    apps: [] as AppRef[],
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

  it('starts from the persona for the app you came from, over Settings’ (10.2)', () => {
    const reviewer = {
      ...editor,
      id: 'p2',
      name: 'Reviewer',
      systemPrompt: 'You review code.',
      model: null,
      reasoning: null,
      apps: [{ bundleId: 'com.apple.dt.Xcode', name: 'Xcode' }],
    } as Persona
    const fromXcode = {
      ...fresh,
      personas: [editor, reviewer],
      cameFromApp: { bundleId: 'com.apple.dt.Xcode', name: 'Xcode' },
    }
    expect(newChatStart(fromXcode)).toEqual({
      model: null,
      systemPrompt: 'You review code.',
      reasoning: null,
      personaId: 'p2',
    })
    // Another app: Settings' persona. And picking none still wins.
    expect(newChatStart({ ...fromXcode, cameFromApp: { bundleId: 'com.apple.Notes', name: 'Notes' } }).personaId).toBe(
      'p1',
    )
    expect(newChatStart({ ...fromXcode, draftPersonaId: null }).personaId).toBeNull()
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

describe('quickStart', () => {
  const opus = { providerId: 'anthropic', modelId: 'opus' }
  const haiku = { providerId: 'anthropic', modelId: 'haiku' }
  const sonnetCode = { providerId: 'claude-code', modelId: 'sonnet' }
  const providers = [
    { ...anthropic, models: [...anthropic.models, { ...haiku, name: 'Haiku' }] },
    {
      id: 'claude-code',
      name: 'Claude Code',
      connected: true,
      models: [{ ...sonnetCode, name: 'Sonnet', capabilities: { reasoning: true, reasoningLevels: ['low', 'high'] } }],
    },
  ] as ProviderInfo[]
  const editor = { id: 'p1', name: 'Editor', systemPrompt: 'You edit.', model: opus, reasoning: 'high' } as Persona
  const state: CommandState = {
    ...base,
    currentChatId: null,
    providers,
    models: providers.flatMap((p) => p.models),
    personas: [editor],
    settings: { ...DEFAULT_SETTINGS, newChatPersona: 'p1', quickModel: haiku },
  }

  it('uses the quick-answer model and Off, keeping the new chat’s persona prompt', () => {
    expect(quickStart(state, null)).toEqual({
      model: haiku,
      systemPrompt: 'You edit.',
      reasoning: 'none',
      personaId: 'p1',
    })
  })

  it('lets the model picked for this question win, and falls back when the setting’s isn’t there', () => {
    expect(quickStart(state, opus).model).toBe(opus)
    const gone = { ...state, settings: { ...state.settings!, quickModel: { providerId: 'openai', modelId: 'x' } } }
    expect(quickStart(gone, null).model).toBe(opus)
  })

  it('keeps the setting’s model when it’s one the pickers leave out (7.24)', () => {
    const routed = { providerId: 'openrouter', modelId: 'unticked/model' } as const
    const unticked = { ...state, models: [...state.models, { ...routed, name: 'Unticked' } as ModelInfo] }
    const quick = { ...unticked, settings: { ...state.settings!, quickModel: routed } }
    expect(quickStart(quick, null).model).toEqual(routed)
  })

  it('follows new chats when the settings say the same', () => {
    const same = { ...state, settings: { ...state.settings!, quickModel: null, quickThinking: null } }
    expect(quickStart(same, null)).toMatchObject({ model: opus, reasoning: 'high' })
  })

  it('sends Off as the lowest level on a model that can’t turn thinking off, as a chat does', () => {
    const start = quickStart(state, sonnetCode)
    expect(start.reasoning).toBe('none')
    expect(
      levelToSend(
        start.reasoning!,
        availableModel(
          providers.flatMap((p) => p.models),
          sonnetCode,
        ),
      ),
    ).toBe('low')
  })

  describe('with a screenshot', () => {
    const mini = { providerId: 'anthropic', modelId: 'mini' }
    const withMini = [...anthropic.models, { ...mini, name: 'Mini', capabilities: { vision: false } }]
    const blind = {
      ...state,
      providers: [{ ...anthropic, models: withMini }] as ProviderInfo[],
      models: withMini,
      settings: { ...state.settings!, newChatPersona: null, quickModel: mini },
      defaultModel: opus,
    }

    it('asks a model that can see when the quick-answer one can’t, and says which it stands in for', () => {
      const { model, insteadOf } = quickModelFor(blind, null, true)
      expect(model).toMatchObject(opus)
      expect(insteadOf).toMatchObject(mini)
      expect(quickStart(blind, null, true).model).toEqual(opus)
    })

    it('keeps the quick-answer model without one, and a model you picked for the question', () => {
      expect(quickModelFor(blind, null, false)).toEqual({ model: mini, insteadOf: null })
      expect(quickModelFor(blind, mini, true)).toEqual({ model: mini, insteadOf: null })
    })

    it('keeps it when no connected model can see', () => {
      const onlyMini = [{ ...mini, name: 'Mini', capabilities: { vision: false } }]
      const none = {
        ...blind,
        providers: [{ ...anthropic, models: onlyMini }] as ProviderInfo[],
        models: onlyMini,
        defaultModel: mini,
      }
      expect(quickModelFor(none, null, true)).toEqual({ model: mini, insteadOf: null })
    })
  })

  it('names the level a chat is sent at, when its model doesn’t list the chat’s own', () => {
    const offOnCode = { ...chat('c1'), model: sonnetCode, reasoning: 'none' } as Chat
    const ctx = commandContext({ ...state, chats: [offOnCode], currentChatId: 'c1', messages: {} })
    expect(ctx.thinkingName).toBe('Low')
  })
})
