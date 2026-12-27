import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CanUseTool, Options } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Tool } from '../../tools/tool'
import type { HarnessCall, HarnessWork } from '../work'
import { claudeCodeModel } from './cli'
import type { RunClaude } from './model'

// The options each run hands the Agent SDK, its permission callback among them. The run itself
// does nothing: these tests only ask the callback what it would do.
const seen = vi.hoisted(() => [] as Options[])
vi.mock('@anthropic-ai/claude-agent-sdk', async (original) => ({
  ...(await original<typeof import('@anthropic-ai/claude-agent-sdk')>()),
  query: ({ options }: { options: Options }) => {
    seen.push(options)
    return { async *[Symbol.asyncIterator]() {}, close() {} }
  },
}))

const folders: string[] = []
afterEach(() => {
  seen.length = 0
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** start_chat as Claude Code sees it: `asksFor` says a card's text, or false with the setting off. */
const startChat = (card: string | false): Tool => ({
  name: 'start_chat',
  description: 'Starts a chat.',
  inputSchema: {} as never,
  needsApproval: false,
  asksAfterOutside: true,
  asksFor: () => card,
  execute: async () => 'started',
})

/** What pockagent's approver is asked when Claude Code calls start_chat in a chat on `mode`. */
async function askedFor(tool: Tool, mode?: HarnessWork['mode']): Promise<HarnessCall> {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'cli-asks-')))
  folders.push(home)
  const approve = vi.fn(async () => ({ allow: true }))
  const model = claudeCodeModel({ path: '/bin/claude', account: 'Pro plan', folder: home }, 'sonnet')
  const run = (model as unknown as { runClaude: RunClaude }).runClaude
  const work: HarnessWork = {
    folder: home,
    sessionId: null,
    onSession: () => {},
    approve,
    ...(mode && { mode }),
    now: async () => ({ ...(mode && { mode }) }),
    tools: [tool],
  }
  const before = seen.length
  void run({ system: '', content: [{ type: 'text', text: 'Review it' }], work })
  // The run reaches the SDK after a few awaits of its own: on a busy machine, not yet here.
  await vi.waitFor(() => expect(seen).toHaveLength(before + 1))
  const canUseTool = seen.at(-1)!.canUseTool as CanUseTool
  const signal = new AbortController().signal
  const answer = await canUseTool('mcp__pockagent__start_chat', { message: 'Review', model: 'Codex' }, {
    signal,
    toolUseID: 't1',
  } as Parameters<CanUseTool>[2])
  expect(answer).toMatchObject({ behavior: 'allow' })
  expect(approve).toHaveBeenCalledTimes(1)
  return (approve.mock.calls[0] as unknown as [HarnessCall])[0]
}

describe('start_chat through Claude Code', () => {
  it('goes without a card with Ask before another model off, unless the reply read outside text', async () => {
    const call = await askedFor(startChat(false))
    // `no-ask`: the approver lets it go, and asks only after outside text (9.19).
    expect(call).toMatchObject({ toolName: 'start_chat', allowed: 'no-ask' })
    expect(call.asksEachTime).toBeUndefined()
    expect(call.summary).toBeUndefined()
  })

  it('asks every time with the setting on, saying where, even in Full access', async () => {
    const card = 'Start it in Codex, with Full access, on a copy of your files'
    for (const mode of [undefined, 'full'] as const) {
      const call = await askedFor(startChat(card), mode)
      expect(call).toMatchObject({ toolName: 'start_chat', asksEachTime: true, summary: card })
      // Nothing the mode allows lets it past the card, and no "Allow in this chat".
      expect(call.allowed).toBeUndefined()
      expect(call.lets).toBeUndefined()
    }
  })
})
