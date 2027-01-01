import { describe, expect, it } from 'vitest'
import type { MergeRequest } from '@shared/merges'
import { BelowError } from '../../folders/merge-watch'
import { describeChatTool } from '@shared/chat-tools'
import type { AttachmentInput, Chat, NewChat } from '@shared/types'
import { chatTools, MAX_READ, type ChatToolDeps } from './chat-tools'
import { jsonSchemaOf } from './tool'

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
    worktree: null,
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

const CODEX = { providerId: 'codex', modelId: 'gpt-5.5' }

function setup(
  here: Chat = tripChat,
  diff: string | null = 'diff --git a/x b/x\n+new line',
  git = true,
  askBeforeOtherModel = false,
  extra: Partial<ChatToolDeps> = {},
) {
  const chats = new Map<string, Chat>([
    [here.id, here],
    ['lisbon', chat({ id: 'lisbon', title: 'Lisbon in spring', lastActiveAt: Date.UTC(2026, 11, 20) })],
    ['old', chat({ id: 'old', title: 'Old and done', archivedAt: 1, lastActiveAt: Date.UTC(2026, 11, 21) })],
  ])
  const started: { text: string; start: NewChat; files: AttachmentInput[] }[] = []
  const merged: { chatId: string; pr?: number }[] = []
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
    pickModel: async (name) =>
      /codex/i.test(name) ? { model: CODEX, name: 'GPT-5.5' } : { error: `No connected model is called “${name}”.` },
    changes: async () => diff,
    canHaveWorktree: () => git,
    defaultMode: async () => 'full',
    asksBeforeOtherModel: () => askBeforeOtherModel,
    mergeWhenGreen: async (chatId, pr, withBelow) => {
      if (pr === 404) throw new Error('fix-login has no open pull request. Open one first.')
      if (pr === 12 && !withBelow?.includes(11))
        throw new BelowError([11], '#12 is built on #11 (Bottom), so merging it merges that one first.')
      merged.push({ chatId, pr })
      const request = mergeRequest({ chatId, pr: pr ?? 7 })
      return { request, along: pr === 12 ? [mergeRequest({ id: 'm0', pr: 11, addedFor: 'm1' })] : [] }
    },
    cancelMerge: async (_chatId, pr) =>
      pr === 9
        ? []
        : pr === 12
          ? [mergeRequest({ pr: 11, status: 'cancelled' }), mergeRequest({ pr: 12, status: 'cancelled' })]
          : [mergeRequest({ pr: pr ?? 7, status: 'cancelled' })],
    ...extra,
  }
  const tools = Object.fromEntries(chatTools(here, deps).map((t) => [t.name, t]))
  const run = (name: string, input: unknown) => tools[name]!.execute(input, { signal: new AbortController().signal })
  return { tools, run, started, chats, merged }
}

const mergeRequest = (patch: Partial<MergeRequest> = {}): MergeRequest => ({
  id: 'm1',
  chatId: 'here',
  folder: '/dev/trip',
  repo: 'me/trip',
  pr: 7,
  title: 'Fix the login',
  url: 'https://github.com/me/trip/pull/7',
  base: 'main',
  head: 'abc',
  askedAt: 0,
  status: 'waiting',
  said: 'Waiting for Check.',
  checks: ['Check'],
  ...patch,
})

describe('the tools for your chats', () => {
  it('starts a chat from this one in the background, with its summary and as this chat is set up', async () => {
    const { run, started, chats } = setup()
    const out = await run('start_chat', { message: '  Book the hotels we listed.  ', title: 'Hotels' })
    expect(out).toEqual({ action: 'started', chatId: 'new', title: 'Hotels', link: 'pockagent://chat/new' })
    expect(started).toHaveLength(1)
    expect(started[0]!.text).toBe('Book the hotels we listed.')
    expect(started[0]!.start).toMatchObject({ folder: '/dev/trip', webSearch: true, reasoning: 'medium' })
    expect(started[0]!.start).toMatchObject({ tools: { code: false }, mcpOff: ['github'] })
    // So the new chat can say it came from this one, and open it.
    expect(started[0]!.start.startedFrom).toBe('here')
    const [linked] = started[0]!.files
    expect(linked).toMatchObject({ kind: 'chat', chat: { chatId: 'here', title: 'Trip planning', form: 'summary' } })
    expect(new TextDecoder().decode(linked!.data)).toBe('Summary of here.')
    expect(chats.get('new')!.title).toBe('Hotels')
  })

  it('says nothing of folders or files to a chat with none, so the new chat isn’t told to read code', () => {
    const fields = (here: Chat) => {
      const schema = jsonSchemaOf(setup(here).tools.start_chat!) as { properties: Record<string, unknown> }
      return Object.keys(schema.properties)
    }
    const plain = setup(chat({ id: 'here' })).tools.start_chat!
    expect(plain.description).not.toMatch(/askFirst|withChanges|copy of the files/)
    expect(plain.description).toMatch(/no folder, and neither will the new one/)
    expect(fields(chat({ id: 'here' }))).toEqual(['message', 'title', 'model'])
    // In a folder, it says how the new chat works there, and offers both.
    const inFolder = setup().tools.start_chat!
    expect(inFolder.description).toMatch(/copy of the files/)
    expect(inFolder.description).not.toMatch(/no folder/)
    expect(fields(tripChat)).toEqual([
      'message',
      'title',
      'model',
      'askFirst',
      'withChanges',
      'pr',
      'branch',
      'newBranch',
    ])
    // Outside git there's no branch to start on (15.11).
    const outside = jsonSchemaOf(setup(tripChat, null, false).tools.start_chat!) as { properties: object }
    expect(Object.keys(outside.properties)).toEqual(['message', 'title', 'model', 'askFirst', 'withChanges'])
    // The other tools for your chats never spoke of one.
    for (const tool of Object.values(setup(chat({ id: 'here' })).tools)) {
      if (tool.name !== 'start_chat') expect(tool.description).not.toMatch(/folder|codebase/)
    }
  })

  it('needs something for the new chat to do', async () => {
    await expect(setup().run('start_chat', { message: '  ' })).rejects.toThrow(/what the new chat should do/)
  })

  it('doesn’t let a chat started in the background start another', () => {
    const { tools } = setup(chat({ id: 'here', task: true }))
    expect(Object.keys(tools)).toEqual(['mark_chat_done', 'find_chats', 'read_chat'])
  })

  it('merges the chat’s pull request when green, or stops one, and tells the model not to watch it', async () => {
    const { run, merged, tools } = setup()
    const out = (await run('merge_when_green', {})) as string
    expect(merged).toEqual([{ chatId: 'here', pr: undefined }])
    expect(out).toBe(
      'Will merge #7 into main once Check passes (https://github.com/me/trip/pull/7). Waiting for Check. pockagent ' +
        'merges it itself and the chat shows when it has; tell the user it will, and don’t check on it.',
    )
    expect(await run('merge_when_green', { pr: 7, cancel: true })).toBe('Stopped: #7 won’t be merged.')
    expect(await run('merge_when_green', { pr: 9, cancel: true })).toBe('No merge was waiting.')
    expect(await run('merge_when_green', { pr: 12, cancel: true })).toBe('Stopped: #11 and #12 won’t be merged.')
    await expect(run('merge_when_green', { pr: 404 })).rejects.toThrow(/no open pull request/)
    expect(tools.merge_when_green!.asksAfterOutside).toBe(true)
    // Only for a chat with a project: one with none has no pull request.
    expect(Object.keys(setup(chat({ id: 'here' })).tools)).not.toContain('merge_when_green')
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

  it('says when a snoozed chat comes back, in a search', async () => {
    const { run, chats } = setup()
    chats.get('lisbon')!.snoozedUntil = new Date(2027, 0, 8, 9, 30).getTime()
    expect(await run('find_chats', { query: 'tram' })).toEqual([
      {
        id: 'lisbon',
        title: 'Lisbon in spring',
        lastUsed: '2026-12-20',
        done: false,
        snoozedUntil: expect.stringMatching(/^2027-01-08 09:30 [+-]\d\d:\d\d$/),
        match: 'the tram up the hill',
      },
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

  it('starts it on the model the user named, or says what there is', async () => {
    const { run, started } = setup()
    // It says which model it picked, so the reply can tell you.
    expect(await run('start_chat', { message: 'Review my code.', model: 'Codex' })).toMatchObject({
      action: 'started',
      model: 'GPT-5.5',
    })
    expect(started[0]!.start.model).toEqual(CODEX)
    await expect(run('start_chat', { message: 'Hi', model: 'Llama' })).rejects.toThrow(/No connected model is called/)
  })

  it('starts on another model without asking, unless the setting says to', async () => {
    const asks = (here: Chat, input: object, git = true) => setup(here, '', git, true).tools.start_chat!.asksFor!(input)
    // Off, as it is by default: it just starts.
    expect(await setup().tools.start_chat!.asksFor!({ message: 'Review', model: 'Codex' })).toBe(false)
    // On a key, in a folder: Codex would work there. The card says how, which no allowance covers.
    expect(await asks(tripChat, { message: 'Review', model: 'Codex' })).toBe(
      'Start a chat from this one (in Codex, with Full access, on a copy of your files)',
    )
    expect(await asks(tripChat, { message: 'Review', model: 'Codex', askFirst: true, title: 'Review' })).toBe(
      'Start a chat: “Review” (in Codex, asking first, on a copy of your files)',
    )
    expect(await asks(tripChat, { message: 'Review', model: 'Codex' }, false)).toBe(
      'Start a chat from this one (in Codex, asking first, in your folder)',
    )
    // This chat's model, named or not, doesn't ask.
    expect(await asks(tripChat, { message: 'Review' })).toBe(false)
    expect(await asks({ ...tripChat, model: CODEX }, { message: 'Review', model: 'Codex' })).toBe(false)
    // Another model that doesn't work in the folder: the card names it.
    expect(await asks(chat({ id: 'here' }), { message: 'Review', model: 'Codex' })).toBe(
      'Start a chat from this one (in Codex)',
    )
  })

  it('works on a copy of this chat’s worktree, asking first when told, never wider', async () => {
    const worktree = { path: '/wt/trip', top: '/wt', branch: 'pockagent/here', repo: '/dev/trip' }
    const working = {
      ...tripChat,
      model: { providerId: 'claude-code', modelId: 'opus' },
      worktree,
      harnessMode: 'full' as const,
    }
    const { run, started } = setup(working)
    await run('start_chat', { message: 'Review my code.', model: 'Codex', askFirst: true })
    expect(started[0]!.start).toMatchObject({ worktreeFrom: worktree, harnessMode: 'ask' })
    const planning = setup({ ...working, harnessMode: 'plan' })
    await planning.run('start_chat', { message: 'Review', askFirst: true })
    expect(planning.started[0]!.start.harnessMode).toBe('plan')
    // A model on a key doesn't work in the folder, so it gets no worktree.
    const onKey = setup({ ...working, model: tripChat.model })
    await onKey.run('start_chat', { message: 'Review' })
    expect(onKey.started[0]!.start.worktreeFrom).toBeUndefined()
  })

  it('asks first when started from a fork’s code, wherever it works (end review of Phase 15)', async () => {
    const worktree = { path: '/wt/trip', top: '/wt', branch: 'pr-7', repo: '/dev/trip', foreign: true }
    const fork = {
      ...tripChat,
      model: { providerId: 'claude-code', modelId: 'opus' },
      worktree,
      harnessMode: 'full' as const,
    }
    const { run, started } = setup(fork)
    await run('start_chat', { message: 'Review my code.', model: 'Codex' })
    expect(started[0]!.start.harnessMode).toBe('ask')
    // A model on keys, which doesn't work in the folder, too.
    const onKey = setup({ ...fork, model: tripChat.model })
    await onKey.run('start_chat', { message: 'Review' })
    expect(onKey.started[0]!.start.harnessMode).toBe('ask')
    // Plan, which changes nothing, stays Plan.
    const planning = setup({ ...fork, harnessMode: 'plan' })
    await planning.run('start_chat', { message: 'Review' })
    expect(planning.started[0]!.start.harnessMode).toBe('plan')
  })

  it('copies the folder itself for a chat working there, or asks first outside git', async () => {
    const inFolder = {
      ...tripChat,
      model: { providerId: 'claude-code', modelId: 'opus' },
      harnessMode: 'full' as const,
    }
    const { run, started } = setup(inFolder)
    await run('start_chat', { message: 'Build it.', model: 'Codex' })
    expect(started[0]!.start).toMatchObject({ worktreeFrom: 'folder', harnessMode: 'full' })
    const outside = setup(inFolder, '', false)
    await outside.run('start_chat', { message: 'Build it.', model: 'Codex' })
    expect(outside.started[0]!.start.worktreeFrom).toBeUndefined()
    expect(outside.started[0]!.start.harnessMode).toBe('ask')
  })

  it('attaches the changes not committed when asked, and says when there are none', async () => {
    const { run, started } = setup()
    await run('start_chat', { message: 'Review', withChanges: true })
    const diff = started[0]!.files[1]!
    expect(diff).toMatchObject({ kind: 'text', name: 'changes.diff' })
    expect(new TextDecoder().decode(diff.data)).toContain('+new line')
    await expect(setup(tripChat, '').run('start_chat', { message: 'R', withChanges: true })).rejects.toThrow(
      /since its last commit/,
    )
    await expect(setup(tripChat, null).run('start_chat', { message: 'R', withChanges: true })).rejects.toThrow(
      /git repo/,
    )
  })
})

describe('merge_when_green, group B review', () => {
  it('asks nothing for one built on others until the user agrees, then names them', async () => {
    const { run, merged } = setup()
    expect(await run('merge_when_green', { pr: 12 })).toBe(
      'Not asked yet. #12 is built on #11 (Bottom), so merging it merges that one first. Tell the user, and call ' +
        'merge_when_green again with withBelow: [11] only if they agree to merge it too.',
    )
    expect(merged).toEqual([])
    expect(await run('merge_when_green', { pr: 12, withBelow: [11] })).toMatch(
      /It also asked to merge #11, below it, which merges first, from the bottom\./,
    )
  })

  it('names the ones below it agreed to on the card', () => {
    expect(describeChatTool('merge_when_green', { pr: 12, withBelow: [10, 11] })).toBe(
      'Merge #10, #11 and #12 when green',
    )
    expect(describeChatTool('merge_when_green', { pr: 12 })).toBe('Merge #12 when green')
  })
})

describe('use_worktree (15.11)', () => {
  const CLAUDE = { providerId: 'claude-code', modelId: 'sonnet' }
  const plan = { branch: 'feature', borrowed: false, foreign: false, make: { from: 'abc', track: 'origin/feature' } }
  const toolsFor = (here: Chat, extra: Partial<ChatToolDeps> = {}, switches = true) => {
    const asked: unknown[] = []
    const deps = {
      getChat: async () => null,
      canHaveWorktree: () => true,
      planSwitch: async () => plan,
      mergeWaiting: () => null,
      uncommitted: async () => 0,
      ...extra,
    } as unknown as ChatToolDeps
    const tools = chatTools(here, deps, switches ? { switchTo: (r) => void asked.push(r) } : {})
    const use = tools.find((t) => t.name === 'use_worktree')
    const run = (input: unknown) => use!.execute(input, { signal: new AbortController().signal })
    return { use, run, asked }
  }
  const claudeChat = chat({ id: 'c', folder: '/dev/app', model: CLAUDE })

  it('is only for a harness in a git folder, in a reply that may move the chat', () => {
    expect(toolsFor(claudeChat).use).toBeDefined()
    expect(toolsFor(chat({ id: 'k', folder: '/dev/app' })).use).toBeUndefined()
    expect(toolsFor(claudeChat, {}, false).use).toBeUndefined()
    expect(toolsFor(claudeChat, { canHaveWorktree: () => false }).use).toBeUndefined()
    expect(toolsFor(chat({ id: 'p', model: CLAUDE })).use).toBeUndefined()
  })

  it('keeps the switch for the end of the reply and says so', async () => {
    const { run, asked } = toolsFor(claudeChat, { uncommitted: async () => 2 })
    const said = (await run({ branch: 'feature' })) as { action: string; note: string }
    expect(said.action).toBe('switching')
    expect(said.note).toContain('When this reply ends')
    // Your folder's changes stay there, and the model is told.
    expect(said.note).toContain('2 files changed and not committed in the user’s folder stay there')
    expect(asked).toEqual([{ plan, stash: false }])
    await expect(run({})).rejects.toThrow('either `pr` or `branch`')
    await expect(run({ pr: 5, branch: 'x' })).rejects.toThrow('either `pr` or `branch`')
  })

  it('refuses changes not committed in its worktree until the user agrees to stash them', async () => {
    const tree = { path: '/w/app', top: '/w/app', branch: 'pockagent/c', repo: '/dev/app' }
    const { run, asked } = toolsFor(chat({ id: 'c', folder: '/dev/app', model: CLAUDE, worktree: tree }), {
      uncommitted: async () => 1,
    })
    await expect(run({ branch: 'feature' })).rejects.toThrow('Ask the user whether to stash them')
    expect(asked).toEqual([])
    await run({ branch: 'feature', stash: true })
    expect(asked).toEqual([{ plan, stash: true }])
  })

  it('refuses changes not committed going into or out of a fork’s code, as that takes a fresh worktree', async () => {
    const tree = { path: '/w/app', top: '/w/app', branch: 'pockagent/c', repo: '/dev/app' }
    const into = toolsFor(chat({ id: 'c', folder: '/dev/app', model: CLAUDE, worktree: tree }), {
      uncommitted: async () => 2,
      planSwitch: async () => ({ ...plan, foreign: true }),
    })
    await expect(into.run({ pr: 7, stash: true })).rejects.toThrow('A fork’s pull request takes a fresh worktree')
    expect(into.asked).toEqual([])
    const out = toolsFor(chat({ id: 'c', folder: '/dev/app', model: CLAUDE, worktree: { ...tree, foreign: true } }), {
      uncommitted: async () => 1,
    })
    await expect(out.run({ branch: 'feature', stash: true })).rejects.toThrow(
      'Leaving a fork’s code takes a fresh worktree',
    )
    expect(out.asked).toEqual([])
  })

  it('won’t leave a merge waiting on the chat’s branch', async () => {
    const { run } = toolsFor(claudeChat, { mergeWaiting: () => 7 })
    await expect(run({ pr: 9 })).rejects.toThrow('waiting to merge #7')
  })

  it('names what it does in a few words', () => {
    expect(describeChatTool('use_worktree', { pr: 512 })).toBe('Go to #512 in its own worktree')
    expect(describeChatTool('use_worktree', { branch: 'fix', create: true })).toBe('New branch fix in its own worktree')
  })
})

describe('read_pull_request and start_chat on a branch (15.11c)', () => {
  const CLAUDE = { providerId: 'claude-code', modelId: 'sonnet' }
  const signal = new AbortController().signal
  const toolsFor = (here: Chat, extra: Partial<ChatToolDeps> = {}) => {
    const read: { folder: string; pr: number; diff: boolean }[] = []
    const started: NewChat[] = []
    const deps = {
      canHaveWorktree: () => true,
      asksBeforeOtherModel: () => false,
      summarise: async () => 'Summary.',
      setTitle: async () => {},
      readPullRequest: async (folder: string, pr: number, diff: boolean) => {
        read.push({ folder, pr, diff })
        return `# #${pr} Gift wrap`
      },
      pickModel: async (name: string) =>
        /claude/i.test(name) ? { model: CLAUDE, name: 'Claude Code' } : { model: here.model, name: 'Sonnet' },
      startTask: async (_text: string, start: NewChat) => {
        started.push(start)
        return 'ab12cd34-new'
      },
      getChat: async (id: string) =>
        id === 'ab12cd34-new'
          ? chat({
              id,
              title: 'Review',
              worktree: started.at(-1)?.worktreeOn
                ? {
                    path: '/w/app',
                    top: '/w/app',
                    repo: '/dev/app',
                    branch: 'pr' in started.at(-1)!.worktreeOn! ? 'pockagent/ab12cd34-pr-7' : 'release',
                    ...('pr' in started.at(-1)!.worktreeOn! && { foreign: true }),
                  }
                : null,
            })
          : here,
      ...extra,
    } as unknown as ChatToolDeps
    const tools = Object.fromEntries(chatTools(here, deps).map((t) => [t.name, t]))
    return { tools, read, started }
  }
  const keysChat = chat({ id: 'k', folder: '/dev/app' })
  const claudeChat = chat({ id: 'c', folder: '/dev/app', model: CLAUDE })

  it('reads a pull request for a model on keys in a git folder, the diff unless left out', async () => {
    const { tools, read } = toolsFor(keysChat)
    const tool = tools.read_pull_request!
    expect(tool.readsOutside).toBe(true)
    expect(await tool.execute({ pr: 44 }, { signal })).toBe('# #44 Gift wrap')
    await tool.execute({ pr: 44, diff: false }, { signal })
    expect(read).toEqual([
      { folder: '/dev/app', pr: 44, diff: true },
      { folder: '/dev/app', pr: 44, diff: false },
    ])
    expect(describeChatTool('read_pull_request', { pr: 44 })).toBe('Read #44 and its changes')
    expect(describeChatTool('read_pull_request', { pr: 44, diff: false })).toBe('Read #44')
    // Claude Code runs gh itself; outside git, or with no folder, there's none to read.
    expect(toolsFor(claudeChat).tools.read_pull_request).toBeUndefined()
    expect(toolsFor(keysChat, { canHaveWorktree: () => false }).tools.read_pull_request).toBeUndefined()
    expect(toolsFor(chat({ id: 'n' })).tools.read_pull_request).toBeUndefined()
  })

  it('starts a Claude Code chat on a pull request in a worktree of its own, saying where it landed', async () => {
    const { tools, started } = toolsFor(claudeChat)
    expect(JSON.stringify(jsonSchemaOf(tools.start_chat!))).toContain('"pr"')
    const said = (await tools.start_chat!.execute({ message: 'Review #7.', pr: 7 }, { signal })) as {
      branch: string
      note: string
    }
    expect(started[0]).toMatchObject({ worktreeOn: { pr: 7 }, harnessMode: null })
    expect(started[0]!.worktreeFrom).toBeUndefined()
    expect(said.branch).toBe('pockagent/ab12cd34-pr-7')
    expect(said.note).toContain('someone else’s fork')
    await tools.start_chat!.execute({ message: 'Fix it.', branch: 'release', newBranch: true }, { signal })
    expect(started[1]!.worktreeOn).toEqual({ branch: 'release', create: true })
    await expect(tools.start_chat!.execute({ message: 'x', pr: 7, branch: 'release' }, { signal })).rejects.toThrow(
      'either `pr` or `branch`',
    )
    expect(describeChatTool('start_chat', { title: 'Review', pr: 7 })).toBe('Start a chat: “Review” (on #7)')
  })

  it('won’t start a chat on keys on a branch, and points at read_pull_request', async () => {
    const { tools, started } = toolsFor(keysChat)
    await expect(tools.start_chat!.execute({ message: 'Review #7.', pr: 7 }, { signal })).rejects.toThrow(
      /Claude Code or Codex.*use read_pull_request/,
    )
    expect(started).toEqual([])
    // Named for Claude Code, from a chat on keys, it starts there.
    await tools.start_chat!.execute({ message: 'Review #7.', pr: 7, model: 'Claude Code' }, { signal })
    expect(started[0]).toMatchObject({ model: CLAUDE, worktreeOn: { pr: 7 } })
  })
})

describe('carry_on_when_done', () => {
  const withWaits = (here: Chat) => {
    const asked: { chatId: string; ask: { pr?: number; minutes?: number }; then: string }[] = []
    let waiting = false
    const deps = {
      carryOnWhenDone: async (chatId: string, ask: { pr?: number; minutes?: number }, then: string) => {
        if (ask.pr === 404) throw new Error('fix-login has no open pull request. Open one first.')
        asked.push({ chatId, ask, then })
        waiting = true
        return ask.minutes !== undefined
          ? `in ${ask.minutes} minutes`
          : `once #${ask.pr ?? 7}’s checks finish (https://github.com/me/trip/pull/${ask.pr ?? 7})`
      },
      cancelCarryOn: () => {
        const had = waiting
        waiting = false
        return had
      },
      canHaveWorktree: () => true,
    } as unknown as ChatToolDeps
    const tools = Object.fromEntries(chatTools(here, deps).map((t) => [t.name, t]))
    const run = (input: unknown) => tools.carry_on_when_done!.execute(input, { signal: new AbortController().signal })
    return { tools, run, asked }
  }

  it('asks for a new turn when the checks finish or the minutes are up, and tells the model to stop', async () => {
    const { run, asked, tools } = withWaits(tripChat)
    expect(await run({ then: 'merge it if green.' })).toBe(
      'pockagent will send a message in this chat once #7’s checks finish (https://github.com/me/trip/pull/7), ' +
        'which starts a new turn. Tell the user, and end your reply now without checking on it.',
    )
    expect(await run({ minutes: 15 })).toMatch(/^pockagent will send a message in this chat in 15 minutes,/)
    expect(asked).toEqual([
      { chatId: tripChat.id, ask: { pr: undefined }, then: 'merge it if green.' },
      { chatId: tripChat.id, ask: { minutes: 15 }, then: '' },
    ])
    await expect(run({ pr: 404 })).rejects.toThrow(/no open pull request/)
    expect(tools.carry_on_when_done!.asksAfterOutside).toBe(true)
  })

  it('stops the wait, and says when there was none', async () => {
    const { run } = withWaits(tripChat)
    await run({ minutes: 5 })
    expect(await run({ cancel: true })).toBe('Stopped: this chat won’t carry on by itself.')
    expect(await run({ cancel: true })).toBe('No wait was set.')
  })

  it('offers only the timer in a chat with no project', async () => {
    const { tools, run } = withWaits(chat({ id: 'here', folder: null }))
    expect(tools.carry_on_when_done!.description).not.toMatch(/pull request/)
    const schema = jsonSchemaOf(tools.carry_on_when_done!) as { properties: object }
    expect(Object.keys(schema.properties)).toEqual(['minutes', 'then', 'cancel'])
    await expect(run({ then: 'check again.' })).rejects.toThrow(/Give `minutes`/)
    expect(await run({ minutes: 5 })).toMatch(/in 5 minutes/)
  })

  it('isn’t offered to a temporary chat, nor without the watcher', () => {
    expect(Object.keys(withWaits(chat({ id: 'here', temporary: true })).tools)).not.toContain('carry_on_when_done')
    expect(Object.keys(setup().tools)).not.toContain('carry_on_when_done')
  })

  it('says what it waits on in a few words', () => {
    expect(describeChatTool('carry_on_when_done', {})).toBe('Carry on when the pull request’s checks finish')
    expect(describeChatTool('carry_on_when_done', { pr: 7 })).toBe('Carry on when #7’s checks finish')
    expect(describeChatTool('carry_on_when_done', { minutes: 10 })).toBe('Carry on in 10 min')
    expect(describeChatTool('carry_on_when_done', { cancel: true })).toBe('Stop waiting')
  })
})

describe('waiting on a chat it started (step 0 of Agents that hand off work)', () => {
  const withTelling = (here: Chat = tripChat, had: { replaced?: string; others: number } = { others: 0 }) => {
    const waits: { chatId: string; started: { chatId: string; title: string; model?: string }; then: string }[] = []
    const found = setup(here, null, true, false, {
      waitForChat: (chatId, started, then) => {
        waits.push({ chatId, started, then })
        return had
      },
    })
    return { ...found, waits }
  }

  it('starts a chat and has pockagent tell this one when it’s done', async () => {
    const { run, waits, tools } = withTelling()
    const schema = jsonSchemaOf(tools.start_chat!) as { properties: object }
    expect(Object.keys(schema.properties)).toEqual(expect.arrayContaining(['tellMeWhenDone', 'then']))
    expect(tools.start_chat!.description).toMatch(/tellMeWhenDone/)
    const action = (await run('start_chat', {
      message: 'Review the login change.',
      title: 'Review login',
      model: 'Codex',
      tellMeWhenDone: true,
      then: 'fix what it finds.',
    })) as { note?: string }
    expect(waits).toEqual([
      {
        chatId: 'here',
        started: { chatId: 'new', title: 'Review login', model: 'GPT-5.5' },
        then: 'fix what it finds.',
      },
    ])
    expect(action.note).toBe(
      'pockagent will send you its last message once its reply ends, which starts a new turn here. Tell the user, then end your reply now without checking on it.',
    )
    // Without asking, it's started as ever, and nothing waits.
    await run('start_chat', { message: 'Another.' })
    expect(waits).toHaveLength(1)
  })

  it('says it joins the others it waits on, or what wait it replaced', async () => {
    const joined = withTelling(tripChat, { others: 2 })
    const note = ((await joined.run('start_chat', { message: 'x', tellMeWhenDone: true })) as { note: string }).note
    expect(note).toMatch(/once its reply ends, when the 2 other chats you’re waiting on have ended too,/)
    const replaced = withTelling(tripChat, { replaced: '#7’s checks', others: 0 })
    const said = ((await replaced.run('start_chat', { message: 'x', tellMeWhenDone: true })) as { note: string }).note
    expect(said).toMatch(/That replaces the wait on #7’s checks this chat had\./)
  })

  it('says it reports back on its row', () => {
    expect(describeChatTool('start_chat', { title: 'Review', model: 'Codex', tellMeWhenDone: true })).toBe(
      'Start a chat: “Review” (in Codex, reporting back)',
    )
  })

  it('isn’t offered in a temporary chat, nor without the watcher', () => {
    const temporary = withTelling(chat({ id: 'here', temporary: true }))
    const fields = (tool: Parameters<typeof jsonSchemaOf>[0]) =>
      Object.keys((jsonSchemaOf(tool) as { properties: object }).properties)
    expect(fields(temporary.tools.start_chat!)).not.toContain('tellMeWhenDone')
    expect(fields(setup().tools.start_chat!)).not.toContain('tellMeWhenDone')
    expect(setup().tools.start_chat!.description).not.toMatch(/tellMeWhenDone/)
  })

  it('won’t let carry_on_when_done drop the chats it waits on', async () => {
    const { run } = setup(tripChat, null, true, false, {
      carryOnWhenDone: async () => 'in 5 minutes',
      cancelCarryOn: () => true,
      waitingOnChats: () => ['“Review login”'],
    })
    await expect(run('carry_on_when_done', { minutes: 5 })).rejects.toThrow(
      /This chat is waiting on “Review login”, which it started/,
    )
    expect(await run('carry_on_when_done', { cancel: true })).toMatch(/^Stopped/)
  })

  it('says what each chat is doing, and which this one started, in find_chats and read_chat', async () => {
    const { run, chats } = setup(tripChat, null, true, false, {
      chatState: async (id) => (id === 'lisbon' ? 'needs-you' : id === 'kid' ? 'replying' : undefined),
    })
    chats.set(
      'kid',
      chat({ id: 'kid', title: 'Review login', startedFrom: 'here', lastActiveAt: Date.UTC(2026, 11, 22) }),
    )
    const latest = (await run('find_chats', { query: '' })) as { id: string; state?: string; startedHere?: true }[]
    expect(latest.map(({ id, state, startedHere }) => ({ id, state, startedHere }))).toEqual([
      { id: 'kid', state: 'replying', startedHere: true },
      { id: 'lisbon', state: 'needs-you', startedHere: undefined },
    ])
    const found = (await run('find_chats', { query: 'tram' })) as { state?: string }[]
    expect(found[0]!.state).toBe('needs-you')
    expect(await run('read_chat', { chatId: 'lisbon' })).toBe(
      'It needs the user: something in it waits for their answer.\n\n“Lisbon in spring”, summarised:\n\nSummary of lisbon.',
    )
    expect(await run('read_chat', { chatId: 'here' })).toMatch(
      /^Chats it started: “Review login” \(ID kid, replying\)\.\n\n“Trip planning”, summarised:/,
    )
  })
})
