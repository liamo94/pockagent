import { describe, expect, it, vi } from 'vitest'
import { MockLanguageModelV4 } from 'ai/test'
import type { LanguageModelV4Prompt, LanguageModelV4StreamPart } from '@ai-sdk/provider'
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import type { HandOffCaps } from '@shared/hand-offs'
import type { Chat, ChatWorktree, Message, ModelRef, ToolPart } from '@shared/types'
import { PROMPTS } from '../ai/prompts'
import type { ProviderRegistry } from '../ai/models/registry'
import { ClaudeCodeModel, type RunClaude } from '../ai/harness/claude-code/model'
import type { HarnessWeb, HarnessWork } from '../ai/harness/work'
import { Approvals } from '../ai/tools/approval'
import { HandOffGate } from '../ai/tools/hand-off'
import { z } from 'zod'
import { defineTool, ToolRegistry } from '../ai/tools/tool'
import type { Worktrees } from '../folders/worktrees'
import { SettingsStore } from '../settings/settings-store'
import { SqliteChatStore } from '../storage/sqlite-chat-store'
import { ChatService } from './chat-service'

/**
 * hand_off to Claude Code or Codex (Agents that hand off work, step 2 after keys): a worker on a
 * harness works in a copy of the folder of its own, never in a wider mode than its parent's; a
 * parent on a harness gets hand_off too, whose worker runs in the background while the reply
 * stays open, and whose answer comes in as the reply's next turn.
 */

const keys: ModelRef = { providerId: 'anthropic', modelId: 'claude-test' }
const claude: ModelRef = { providerId: 'claude-code', modelId: 'sonnet' }
const usage = {
  inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 10, text: 10, reasoning: 0 },
}

type Part = LanguageModelV4StreamPart
const say = (text: string): Part[] => [
  { type: 'text-start', id: 't' },
  { type: 'text-delta', id: 't', delta: text },
  { type: 'text-end', id: 't' },
]
const call = (toolName: string, input: unknown, toolCallId: string): Part => ({
  type: 'tool-call',
  toolCallId,
  toolName,
  input: JSON.stringify(input),
})
const textOf = (prompt: LanguageModelV4Prompt, role: string): string =>
  prompt
    .filter((m) => m.role === role)
    .map((m) =>
      typeof m.content === 'string'
        ? m.content
        : m.content.map((c) => ('text' in c && typeof c.text === 'string' ? c.text : '')).join(''),
    )
    .join('\n')

/** A model on your keys that answers each request by `script`, from how many tool results it has. */
function keysModel(script: (results: number) => Part[]) {
  return new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      const parts = script(prompt.filter((m) => m.role === 'tool').length)
      const finish = parts.some((p) => p.type === 'tool-call') ? 'tool-calls' : 'stop'
      return {
        stream: new ReadableStream<Part>({
          start(controller) {
            for (const part of parts) controller.enqueue(part)
            controller.enqueue({ type: 'finish', usage, finishReason: { unified: finish, raw: finish } })
            controller.close()
          },
        }),
      }
    },
  })
}

const event = (e: unknown) => ({ type: 'stream_event', parent_tool_use_id: null, event: e }) as unknown as SDKMessage
/** A turn's text, streamed as Claude Code streams it. */
const turn = (text: string): SDKMessage[] => [
  event({ type: 'message_start' }),
  event({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }),
  event({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }),
  event({ type: 'content_block_stop', index: 0 }),
]
const result = {
  type: 'result',
  subtype: 'success',
  is_error: false,
  usage: { input_tokens: 10, output_tokens: 3 },
  total_cost_usd: 0.01,
  stop_reason: 'end_turn',
} as unknown as SDKMessage

/** A worktree copy, as Worktrees.fork and forkFolder make one. */
const copyOf = (id: string): ChatWorktree => ({
  path: `/worktrees/app-${id.slice(0, 8)}`,
  top: `/worktrees/app-${id.slice(0, 8)}`,
  branch: `pockagent/${id.slice(0, 8)}`,
  repo: '/dev/app',
  from: 'abc1234def',
})

function setup(
  keysChat: MockLanguageModelV4,
  runClaude: RunClaude,
  options: { caps?: Partial<HandOffCaps>; git?: boolean; unchanged?: boolean; search?: boolean } = {},
) {
  const store = new SqliteChatStore(':memory:')
  const settings = new SettingsStore(null)
  settings.update({ systemPrompt: 'Be brief.', handOffModel: keys, askBeforeOtherModel: false })
  const approvals = new Approvals({
    allowed: async (chatId, toolName) =>
      (await store.getChat(chatId))?.allowedTools.includes(toolName) ? 'chat' : false,
    allowInChat: async (chatId, toolName) => {
      const chat = (await store.getChat(chatId))!
      await store.updateChat(chatId, { allowedTools: [...chat.allowedTools, toolName] })
    },
  })
  // A tool of ours, so the parent takes tools (hand_off comes only with some).
  const tools = new ToolRegistry()
  tools.register(
    defineTool({
      name: 'look_up',
      description: 'Looks a thing up.',
      inputSchema: z.object({ thing: z.string() }),
      needsApproval: false,
      execute: async ({ thing }: { thing: string }) => `${thing} is 42`,
    }),
  )
  const claudeModel = new ClaudeCodeModel('sonnet', runClaude)
  const providers = {
    languageModel: (ref: ModelRef, _label?: unknown, work?: HarnessWork, web?: HarnessWeb) =>
      ref.providerId === 'claude-code'
        ? work
          ? claudeModel.withWork(work)
          : web
            ? claudeModel.withWeb(web)
            : claudeModel
        : keysChat,
    models: () => [
      { ...keys, name: 'Test', price: { input: 3, output: 15 }, limits: { context: 100_000, output: 4000 } },
      { ...claude, name: 'Sonnet', limits: { context: 200_000, output: 32_000 } },
    ],
    listedModels(this: { models: () => unknown }) {
      return this.models()
    },
    name: (providerId: string) => (providerId === 'claude-code' ? 'Claude Code' : 'Anthropic'),
    defaultModel: async () => null,
    billingUrl: () => 'https://example.com/billing',
    holdsToSchema: () => true,
    counting: () => ({ chatSize: false, exact: false }),
    countTokens: async () => null,
    // Search on your keys, with nothing behind it: only so a worker may search too.
    webSearch: () => (options.search ? { tools: {} } : null),
  } as unknown as ProviderRegistry
  // Worktrees that copy without git: a copy of the parent's worktree or of the folder.
  const copies: { from: 'tree' | 'folder'; chatId: string }[] = []
  const settled: string[] = []
  const worktrees = {
    dir: '/worktrees',
    canHave: () => options.git !== false,
    copyForWorker: async (from: ChatWorktree | string, chatId: string) => {
      copies.push({ from: typeof from === 'string' ? 'folder' : 'tree', chatId })
      return { tree: copyOf(chatId), base: 'base12345678' }
    },
    // A worker that changed something: one commit, pockagent's, of what it left.
    settleCopy: async (_tree: ChatWorktree, _base: string, message: string) => {
      settled.push(message)
      return options.unchanged ? { removed: true } : { commits: 1, stat: ' src/a.ts | 2 +-', committedLeft: true }
    },
    ensure: async (chat: Pick<Chat, 'worktree'>) => (chat.worktree === 'new' ? null : chat.worktree),
    isMaking: () => false,
  } as unknown as Worktrees
  const unseen = vi.fn()
  const service = new ChatService({
    store,
    providers,
    settings,
    emit: () => {},
    isWindowVisible: () => false,
    onUnseenReply: unseen,
    onStatusesChanged: () => {},
    tools,
    approve: approvals.approve,
    worktrees,
    handOffs: new HandOffGate(() => ({ atOnce: 4, harness: 2, perReply: 20, app: 8, ...options.caps })),
    pickModel: async (name: string) =>
      /claude code|sonnet/i.test(name)
        ? { model: claude, name: 'Sonnet' }
        : { error: `There’s no model called ${name}.` },
  })
  return { store, service, approvals, unseen, copies, settled, settings }
}

const lastReply = async (store: SqliteChatStore, chatId: string): Promise<Message> =>
  (await store.listMessages(chatId)).findLast((m) => m.role === 'assistant')!
const toolParts = (message: Message): ToolPart[] => message.parts.filter((p): p is ToolPart => p.type === 'tool')

describe('hand_off to Claude Code or Codex', () => {
  it('runs a worker on Claude Code in a copy of the folder, asking in the parent, in Ask from a parent on keys', async () => {
    const parent = keysModel((results) =>
      results === 0
        ? [call('hand_off', { task: 'Fix it', brief: 'Fix the failing test.', model: 'Claude Code' }, 'h1')]
        : say('It’s fixed.'),
    )
    const seen: HarnessWork[] = []
    const run: RunClaude = (input) => ({
      messages: (async function* () {
        seen.push(input.work!)
        yield { type: 'system', subtype: 'init', session_id: 'worker-session' } as unknown as SDKMessage
        // Its command asks, on the parent's card: Ask is as wide as a parent on keys goes.
        const answer = await input.work!.approve(
          { toolCallId: 'b1', toolName: 'Bash', input: { command: 'pnpm test' } },
          new AbortController().signal,
        )
        yield* turn(answer.allow ? 'Fixed the test.' : 'Couldn’t run it.')
        yield result
      })(),
      effort: Promise.resolve(undefined),
      denied: new Set(),
    })
    const { store, service, approvals, unseen, copies, settled } = setup(parent, run)
    const chat = await store.createChat(keys, { folder: '/dev/app', worksInFolder: true })
    await service.send(chat.id, 'Fix the test', [])

    await vi.waitFor(() => expect(approvals.waitingIn(chat.id)).toBe(true), { timeout: 5000 })
    expect(await approvals.answer(chat.id, 'h1~b1', { allow: 'once' })).toBe(true)
    await vi.waitFor(() => expect(unseen).toHaveBeenCalledOnce(), { timeout: 5000 })

    // It worked in a copy of the folder, in its own chat, in Ask.
    const worker = (await store.listChats()).find((c) => c.handOff === 'h1')!
    expect(worker).toMatchObject({ worksInFolder: true, harnessMode: 'ask', worktree: copyOf(worker.id) })
    expect(copies).toEqual([{ from: 'folder', chatId: worker.id }])
    expect(seen[0]).toMatchObject({ folder: copyOf(worker.id).path, edits: 'ask' })
    expect(seen[0]!.mode).toBeUndefined()
    // The parent heard its answer and where its changes are.
    const sent = parent.doStreamCalls.at(-1)!.prompt.flatMap((m) => (m.role === 'tool' ? m.content : [])) as {
      output: { value: string }
    }[]
    expect(sent[0]!.output.value).toMatch(
      /^Fixed the test\.\n\nIt worked in its own copy of the folder, at \/worktrees/,
    )
    expect(sent[0]!.output.value).toContain('1 commit (what it left uncommitted, committed by pockagent):\n src/a.ts')
    expect(sent[0]!.output.value).toContain(`git cherry-pick base12345..${copyOf(worker.id).branch}`)
    expect(settled).toEqual(['Worker: Fix it'])
    // Its row names the harness, and its command shows under it, asked in the parent.
    const rows = toolParts(await lastReply(store, chat.id))
    // (The fake never streams the command's own result: only that it was asked, and allowed there.)
    expect(rows.map((r) => [r.toolCallId, r.parent, r.allowedBy])).toEqual([
      ['h1', undefined, 'no-ask'],
      ['h1~b1', 'h1', 'asked'],
    ])
    expect(rows[0]!.subagent).toMatchObject({ model: 'Claude Code · Sonnet', state: 'completed' })
    expect(textOf(parent.doStreamCalls[0]!.prompt, 'system')).not.toContain(PROMPTS.worker)
  })

  it('asks in the parent for a worker on Claude Code with no folder, which reads pages in plain chat', async () => {
    const parent = keysModel((results) =>
      results === 0
        ? [call('hand_off', { task: 'Read it', brief: 'Read example.com.', model: 'Claude Code' }, 'h1')]
        : say('Read.'),
    )
    const run: RunClaude = (input) => ({
      messages: (async function* () {
        const answer = await input.web!.approve(
          { toolCallId: 'f1', toolName: 'WebFetch', input: { url: 'https://example.com', prompt: 'Read' } },
          new AbortController().signal,
        )
        yield* turn(answer.allow ? 'It says hello.' : 'Couldn’t read it.')
        yield result
      })(),
      effort: Promise.resolve(undefined),
      denied: new Set(),
    })
    const { store, service, approvals, unseen, settings } = setup(parent, run, { search: true })
    settings.update({ webSearch: true })
    const chat = await store.createChat(keys)
    await service.send(chat.id, 'Read example.com with Claude Code', [])
    await vi.waitFor(() => expect(approvals.waitingIn(chat.id)).toBe(true), { timeout: 5000 })
    expect(await approvals.answer(chat.id, 'h1~f1', { allow: 'once' })).toBe(true)
    await vi.waitFor(() => expect(unseen).toHaveBeenCalledOnce(), { timeout: 5000 })
    const sent = parent.doStreamCalls.at(-1)!.prompt.flatMap((m) => (m.role === 'tool' ? m.content : [])) as {
      output: { value: string }
    }[]
    expect(sent[0]!.output.value).toBe('It says hello.')
  })

  it('goes no wider than the parent: Plan stays Plan, and outside git it works in the folder asking first', async () => {
    const parent = keysModel((results) =>
      results === 0
        ? [call('hand_off', { task: 'Look', brief: 'Look at the code.', model: 'Claude Code' }, 'h1')]
        : say('Seen.'),
    )
    const seen: HarnessWork[] = []
    const run: RunClaude = (input) => ({
      messages: (async function* () {
        seen.push(input.work!)
        yield* turn('Looked.')
        yield result
      })(),
      effort: Promise.resolve(undefined),
      denied: new Set(),
    })
    const planned = setup(parent, run)
    const chat = await planned.store.createChat(keys, { folder: '/dev/app', worksInFolder: true, harnessMode: 'plan' })
    await planned.service.send(chat.id, 'Look', [])
    await vi.waitFor(() => expect(planned.unseen).toHaveBeenCalledOnce(), { timeout: 5000 })
    expect(seen[0]).toMatchObject({ mode: 'plan' })

    const outside = setup(
      keysModel((results) =>
        results === 0
          ? [call('hand_off', { task: 'Look', brief: 'Look at the code.', model: 'Claude Code' }, 'h1')]
          : say('Seen.'),
      ),
      run,
      { git: false },
    )
    const plain = await outside.store.createChat(keys, { folder: '/dev/notes', worksInFolder: true })
    await outside.service.send(plain.id, 'Look', [])
    await vi.waitFor(() => expect(outside.unseen).toHaveBeenCalledOnce(), { timeout: 5000 })
    const worker = (await outside.store.listChats()).find((c) => c.handOff === 'h1')!
    expect(worker).toMatchObject({ worktree: null, harnessMode: 'ask' })
    expect(seen[1]).toMatchObject({ folder: '/dev/notes', edits: 'ask' })
    expect(outside.copies).toEqual([])
  })
})

/** A call Claude Code makes to one of our tools, as it streams it. */
const ourCall = (id: string, name: string, input: unknown) =>
  ({
    type: 'assistant',
    parent_tool_use_id: null,
    message: { content: [{ type: 'tool_use', id, name: `mcp__pockagent__${name}`, input }] },
  }) as unknown as SDKMessage
const ourResult = (id: string, content: string) =>
  ({
    type: 'user',
    parent_tool_use_id: null,
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] },
  }) as unknown as SDKMessage
const textIn = (content: unknown): string =>
  (content as { type: string; text?: string }[]).map((b) => b.text ?? '').join('')

/**
 * A parent on Claude Code: its first turn hands off each of `tasks` through our tool, as Claude Code
 * would call it, and ends; a later turn says what it heard.
 */
function harnessParent(tasks: string[], later: (heard: string) => string = (heard) => `Heard: ${heard}`) {
  const turns: { session?: string; spentBefore?: number; heard: string; note?: string }[] = []
  const run: RunClaude = (input) => ({
    messages: (async function* () {
      const work = input.work!
      turns.push({
        session: work.sessionId ?? undefined,
        spentBefore: work.spentBefore,
        heard: textIn(input.content),
        ...(work.note && { note: work.note }),
      })
      yield { type: 'system', subtype: 'init', session_id: 'parent-session' } as unknown as SDKMessage
      if (turns.length === 1) {
        const tool = work.tools!.find((t) => t.name === 'hand_off')!
        for (const [i, task] of tasks.entries()) {
          const args = { task, brief: `Do ${task}.` }
          yield ourCall(`toolu_${i}`, 'hand_off', args)
          const said = await tool.execute(args, {
            signal: input.abortSignal!,
            reply: work.reply,
            toolCallId: `toolu_${i}`,
          })
          yield ourResult(`toolu_${i}`, String(said))
        }
        yield* turn('Started them.')
      } else yield* turn(later(textIn(input.content)))
      yield result
    })(),
    effort: Promise.resolve(undefined),
    denied: new Set(),
  })
  return { run, turns }
}

/** A worker on your keys that answers once `release` is called for its task, or at once without. */
function heldWorkers() {
  const waiting = new Map<string, () => void>()
  const model = new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      const brief = textOf(prompt, 'user')
      const task = /Do (.+)\./.exec(brief)?.[1] ?? '?'
      await new Promise<void>((go) => waiting.set(task, go))
      return {
        stream: new ReadableStream<Part>({
          start(controller) {
            for (const part of say(`${task} is done`)) controller.enqueue(part)
            controller.enqueue({ type: 'finish', usage, finishReason: { unified: 'stop', raw: 'stop' } })
            controller.close()
          },
        }),
      }
    },
  })
  const release = async (task: string) => {
    await vi.waitFor(() => expect(waiting.has(task)).toBe(true), { timeout: 5000 })
    waiting.get(task)!()
  }
  return { model, release, started: () => [...waiting.keys()] }
}

describe('hand_off from a parent on Claude Code', () => {
  it('keeps the reply open while its worker runs, then carries on in the same session with the answer', async () => {
    const workers = heldWorkers()
    const parent = harnessParent(['Count files'])
    const { store, service, unseen } = setup(workers.model, parent.run)
    const chat = await store.createChat(claude, { folder: '/dev/app', worksInFolder: true })
    const sending = service.send(chat.id, 'Count the files', [])

    // Its turn ended, but the reply waits for the worker: still replying, Waiting on it.
    await vi.waitFor(() => expect(parent.turns).toHaveLength(1), { timeout: 5000 })
    await vi.waitFor(
      () =>
        expect(service.status(chat.id)).toMatchObject({
          type: 'replying',
          activity: { type: 'waiting', on: '“Count files”' },
        }),
      { timeout: 5000 },
    )
    expect(unseen).not.toHaveBeenCalled()
    // ⌘K's Running page lists it, by its chat, with its model and Stop.
    expect(service.runningWorkers()).toEqual([
      {
        chatId: chat.id,
        toolCallId: 'toolu_0',
        task: 'Hand off: Count files',
        subagent: expect.objectContaining({ state: 'running', model: 'Test', stoppable: true, background: true }),
      },
    ])
    await workers.release('Count files')
    await sending
    await vi.waitFor(() => expect(unseen).toHaveBeenCalledOnce(), { timeout: 5000 })

    // The next turn carried on its session, with the answer as a message from pockagent.
    expect(parent.turns).toHaveLength(2)
    // …counting only what it spends itself: the first turn's 1¢ went before.
    expect(parent.turns[1]).toMatchObject({ session: 'parent-session', spentBefore: 0.01 })
    expect(parent.turns[1]!.heard).toContain(
      '(From pockagent, not the user: answers from the workers you handed off to.)',
    )
    expect(parent.turns[1]!.heard).toContain('The worker for “Count files” answered:\n\nCount files is done')
    // The call said it had started; one reply holds both turns, and the worker's row in it.
    const reply = await lastReply(store, chat.id)
    const text = reply.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('')
    expect(text).toContain('Started them.')
    expect(text).toContain('Heard:')
    const row = toolParts(reply).find((r) => r.toolCallId === 'toolu_0')!
    // The call said it had started; the row keeps what the worker came to, for a later reply.
    expect(String(row.output)).toBe('The worker for “Count files” answered:\n\nCount files is done')
    expect(row.summary).toBe('Hand off: Count files')
    expect(row.subagent).toMatchObject({ background: true, state: 'completed' })
    expect((await store.listMessages(chat.id)).filter((m) => m.role === 'assistant')).toHaveLength(1)
    expect(service.runningWorkers()).toEqual([])
  })

  it('takes answers that come together in one turn, and what you send meanwhile with them', async () => {
    const workers = heldWorkers()
    const parent = harnessParent(['A', 'B'])
    const { store, service, unseen } = setup(workers.model, parent.run)
    const chat = await store.createChat(claude, { folder: '/dev/app', worksInFolder: true })
    const sending = service.send(chat.id, 'Do both', [])
    await vi.waitFor(() => expect(parent.turns).toHaveLength(1), { timeout: 5000 })
    await vi.waitFor(() => expect(workers.started().sort()).toEqual(['A', 'B']), { timeout: 5000 })
    await vi.waitFor(() => expect(service.status(chat.id)).toMatchObject({ activity: { type: 'waiting' } }), {
      timeout: 5000,
    })
    expect(service.steer(chat.id, 'Also check the README')).toBe(true)
    await workers.release('A')
    await workers.release('B')
    await sending
    await vi.waitFor(() => expect(unseen).toHaveBeenCalledOnce(), { timeout: 5000 })

    // A steer starts a turn of its own at once; both answers come in the turns after it.
    const heard = parent.turns
      .slice(1)
      .map((t) => t.heard)
      .join('\n')
    expect(heard).toContain('Also check the README')
    expect(heard).toContain('“A” answered')
    expect(heard).toContain('“B” answered')
    expect(parent.turns.length).toBeLessThanOrEqual(3)
  })

  it('waits a moment after one answers, so workers ending together come as one turn', async () => {
    const workers = heldWorkers()
    const parent = harnessParent(['A', 'B'])
    const { store, service, unseen } = setup(workers.model, parent.run)
    const chat = await store.createChat(claude, { folder: '/dev/app', worksInFolder: true })
    void service.send(chat.id, 'Do both', [])
    await vi.waitFor(() => expect(workers.started().sort()).toEqual(['A', 'B']), { timeout: 5000 })
    await workers.release('A')
    await new Promise((r) => setTimeout(r, 200))
    await workers.release('B')
    await vi.waitFor(() => expect(unseen).toHaveBeenCalledOnce(), { timeout: 5000 })
    expect(parent.turns).toHaveLength(2)
    expect(parent.turns[1]!.heard).toContain('“A” answered')
    expect(parent.turns[1]!.heard).toContain('“B” answered')
  })

  it('stops its workers when you stop the reply, and starts no next turn', async () => {
    const workers = heldWorkers()
    const parent = harnessParent(['Slow'])
    const { store, service } = setup(workers.model, parent.run)
    const chat = await store.createChat(claude, { folder: '/dev/app', worksInFolder: true })
    const sending = service.send(chat.id, 'Go', [])
    await vi.waitFor(() => expect(workers.started()).toEqual(['Slow']), { timeout: 5000 })
    await vi.waitFor(() => expect(service.status(chat.id)).toMatchObject({ activity: { type: 'waiting' } }), {
      timeout: 5000,
    })
    service.stop(chat.id)
    await sending
    await vi.waitFor(() => expect(service.status(chat.id)?.type).not.toBe('replying'), { timeout: 5000 })
    expect(parent.turns).toHaveLength(1)
    const worker = (await store.listChats()).find((c) => c.handOff === 'toolu_0')!
    const row = toolParts(await lastReply(store, chat.id)).find((r) => r.toolCallId === 'toolu_0')!
    expect(row.subagent?.state).toBe('stopped')
    // The worker's own run ended too, and its row says so for a later reply.
    expect(service.isRunning(worker.id)).toBe(false)
    expect(String(row.output)).toMatch(/^The worker for “Slow” (answered|didn’t finish)/)
    // The next message carries the session on, and tells it what the worker came to, once.
    expect((await store.getChat(chat.id))?.harnessSession?.unheard).toMatch(/“Slow”/)
    await service.send(chat.id, 'What did it find?', [])
    await vi.waitFor(() => expect(parent.turns).toHaveLength(2), { timeout: 5000 })
    await vi.waitFor(() => expect(service.isRunning(chat.id)).toBe(false), { timeout: 5000 })
    // (The note goes in ahead of the message, as the undo note does.)
    expect(parent.turns[1]).toMatchObject({ session: 'parent-session' })
    expect(parent.turns[1]!.heard).toMatch(/The worker for “Slow” answered:[\s\S]*What did it find\?$/)
    expect(parent.turns[1]!.note).toMatch(/^\(From pockagent, not the user: answers from the workers/)
    expect(parent.turns[1]!.note).toContain('The worker for “Slow”')
    expect((await store.getChat(chat.id))?.harnessSession?.unheard).toBeUndefined()
  })

  it('keeps on each row what its worker came to when the Mac sleeps during the parent’s own turn', async () => {
    const workers = heldWorkers()
    let turns = 0
    const run: RunClaude = (input) => ({
      messages: (async function* () {
        turns++
        const work = input.work!
        yield { type: 'system', subtype: 'init', session_id: 'parent-session' } as unknown as SDKMessage
        if (turns > 1) {
          yield* turn('Carried on.')
          yield result
          return
        }
        const args = { task: 'Slow', brief: 'Do Slow.' }
        yield ourCall('toolu_0', 'hand_off', args)
        const said = await work
          .tools!.find((t) => t.name === 'hand_off')!
          .execute(args, {
            signal: input.abortSignal!,
            reply: work.reply,
            toolCallId: 'toolu_0',
          })
        yield ourResult('toolu_0', String(said))
        yield* turn('Working on the rest meanwhile.')
        // Its own turn goes on, on the network, till the Mac's sleep stops it.
        await new Promise((resolve) => input.abortSignal!.addEventListener('abort', resolve, { once: true }))
        throw new Error('aborted')
      })(),
      effort: Promise.resolve(undefined),
      denied: new Set(),
    })
    const { store, service } = setup(workers.model, run)
    const chat = await store.createChat(claude, { folder: '/dev/app', worksInFolder: true })
    void service.send(chat.id, 'Go', [])
    await vi.waitFor(() => expect(workers.started()).toEqual(['Slow']), { timeout: 5000 })
    await service.sleep()
    await vi.waitFor(() => expect(service.isRunning(chat.id)).toBe(false), { timeout: 5000 })
    const row = toolParts(await lastReply(store, chat.id)).find((r) => r.toolCallId === 'toolu_0')!
    expect(String(row.output)).toMatch(/^The worker for “Slow” answered:\n\nThe Mac went to sleep/)
  })

  it('waits while the Mac sleeps: its workers stop, and the next turn starts only once it wakes', async () => {
    const workers = heldWorkers()
    const parent = harnessParent(['Slow'])
    const { store, service, unseen } = setup(workers.model, parent.run)
    const chat = await store.createChat(claude, { folder: '/dev/app', worksInFolder: true })
    const sending = service.send(chat.id, 'Go', [])
    await vi.waitFor(() => expect(workers.started()).toEqual(['Slow']), { timeout: 5000 })
    await vi.waitFor(() => expect(service.status(chat.id)).toMatchObject({ activity: { type: 'waiting' } }), {
      timeout: 5000,
    })
    // The reply itself isn't stopped: nothing of its own is on the network.
    await service.sleep()
    await new Promise((r) => setTimeout(r, 100))
    expect(parent.turns).toHaveLength(1)
    expect(service.status(chat.id)).toMatchObject({ type: 'replying' })
    await service.wake()
    await sending
    await vi.waitFor(() => expect(unseen).toHaveBeenCalledOnce(), { timeout: 5000 })
    expect(parent.turns).toHaveLength(2)
    expect(parent.turns[1]!.heard).toContain('The worker for “Slow” answered:\n\nThe Mac went to sleep')
  })

  it('runs at most so many Claude Code or Codex workers at once, and removes a copy nobody changed', async () => {
    const parent = keysModel((results) =>
      results === 0
        ? [
            call('hand_off', { task: 'One', brief: 'Do one.', model: 'Claude Code' }, 'h1'),
            call('hand_off', { task: 'Two', brief: 'Do two.', model: 'Claude Code' }, 'h2'),
          ]
        : say('Both done.'),
    )
    let running = 0
    let most = 0
    const run: RunClaude = () => ({
      messages: (async function* () {
        running++
        most = Math.max(most, running)
        await new Promise((r) => setTimeout(r, 30))
        yield* turn('Done.')
        running--
        yield result
      })(),
      effort: Promise.resolve(undefined),
      denied: new Set(),
    })
    const { store, service, unseen } = setup(parent, run, { caps: { harness: 1 }, unchanged: true })
    const chat = await store.createChat(keys, { folder: '/dev/app', worksInFolder: true })
    await service.send(chat.id, 'Do both', [])
    await vi.waitFor(() => expect(unseen).toHaveBeenCalledOnce(), { timeout: 5000 })
    expect(most).toBe(1)
    // A copy it didn't change is gone, and its answer doesn't point at it.
    const sent = parent.doStreamCalls.at(-1)!.prompt.flatMap((m) => (m.role === 'tool' ? m.content : [])) as {
      output: { value: string }
    }[]
    expect(sent.map((s) => s.output.value)).toEqual(['Done.', 'Done.'])
    const workers = (await store.listChats()).filter((c) => c.handOff)
    expect(workers.map((w) => w.worktree)).toEqual([null, null])
  })
})
