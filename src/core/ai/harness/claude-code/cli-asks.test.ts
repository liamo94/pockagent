import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CanUseTool, Options } from '@anthropic-ai/claude-agent-sdk'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Tool } from '../../tools/tool'
import type { HarnessCall, HarnessWeb, HarnessWork } from '../work'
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

// Test files share a worker's modules (`isolate: false`, vitest.config.ts), so another file may
// have loaded cli.ts with the real SDK already: this one loads a fresh copy, which gets the mock,
// and leaves a fresh start for the files after it.
let claudeCodeModel: typeof import('./cli').claudeCodeModel
beforeAll(async () => {
  vi.resetModules()
  ;({ claudeCodeModel } = await import('./cli'))
})
afterAll(() => {
  vi.resetModules()
})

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
  run({ system: '', content: [{ type: 'text', text: 'Review it' }], work })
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

/** What pockagent's approver is asked when Claude Code reads a page in a chat with no project. */
async function pageAsked(web: Partial<HarnessWeb>, settings?: object): Promise<HarnessCall> {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'cli-asks-')))
  folders.push(home)
  if (settings) writeFileSync(join(home, 'settings.json'), JSON.stringify(settings))
  const approve = vi.fn(async () => ({ allow: true }))
  const model = claudeCodeModel({ path: '/bin/claude', account: 'Pro plan', folder: home }, 'sonnet')
  const run = (model as unknown as { runClaude: RunClaude }).runClaude
  run({ system: '', content: [{ type: 'text', text: 'Read it' }], web: { search: true, fetch: true, approve, ...web } })
  const canUseTool = seen.at(-1)!.canUseTool as CanUseTool
  const answer = await canUseTool('WebFetch', { url: 'https://github.com/x', prompt: 'Read' }, {
    signal: new AbortController().signal,
    toolUseID: 't1',
  } as Parameters<CanUseTool>[2])
  expect(answer).toMatchObject({ behavior: 'allow' })
  return (approve.mock.calls[0] as unknown as [HarnessCall])[0]
}

describe('a page in a chat with no project', () => {
  it('asks per site in Ask, as plain chat always did', async () => {
    const call = await pageAsked({ full: false, now: async () => false })
    expect(call).toMatchObject({ toolName: 'WebFetch' })
    expect(call.allowed).toBeUndefined()
  })

  it('goes without its card in Full access', async () => {
    expect(await pageAsked({ full: true, now: async () => true })).toMatchObject({ allowed: 'full' })
  })

  it('follows a mode picked while it runs: its card goes once you pick Full access', async () => {
    let full = false
    const call = await pageAsked({ full, now: async () => full })
    expect(call.allowed).toBeUndefined()
    full = true
    expect(await call.lets!()).toBe('full')
  })

  it('asks in Full access that Claude Code’s settings turn off', async () => {
    const call = await pageAsked({ full: true }, { permissions: { disableBypassPermissionsMode: 'disable' } })
    expect(call.allowed).toBeUndefined()
  })
})

describe('the system prompt of a chat at work', () => {
  it('is rendered fresh on every run, so a resumed session gets the one given now', async () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'cli-system-')))
    folders.push(home)
    const model = claudeCodeModel({ path: '/bin/claude', account: 'Pro plan', folder: home }, 'sonnet')
    const run = (model as unknown as { runClaude: RunClaude }).runClaude
    const work: HarnessWork = {
      folder: home,
      sessionId: 'session-1',
      onSession: () => {},
      approve: async () => ({ allow: true }),
    }
    run({ system: 'Answer as a pirate.', content: [{ type: 'text', text: 'Hi' }], work })
    const options = seen.at(-1)!
    expect(options.resume).toBe('session-1')
    // Claude Code would otherwise send the session's first system prompt, whatever this run gave.
    expect(options.systemPrompt).toMatchObject({ type: 'preset', preset: 'claude_code', snapshot: false })
    expect((options.systemPrompt as { append: string }).append).toContain('Answer as a pirate.')
  })
})
