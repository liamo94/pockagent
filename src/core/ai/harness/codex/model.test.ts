import { describe, expect, it } from 'vitest'
import { streamText } from 'ai'
import { connectOver } from './app-server'
import { CodexModel, codexModelInfo, type CodexEvent, type RunCodex } from './model'
import { unwrapCommand } from './tools'

/** A fake Codex turn: its notifications, with `denied` the calls you said no to. */
function fakeCodex(events: CodexEvent[], denied: string[] = []) {
  const calls: Parameters<RunCodex>[0][] = []
  const run: RunCodex = (input) => {
    calls.push(input)
    return {
      events: (async function* () {
        yield* events
      })(),
      denied: new Set(denied),
    }
  }
  return { model: new CodexModel('gpt-6.3-astra', run), calls }
}

const usage = {
  method: 'thread/tokenUsage/updated',
  params: {
    tokenUsage: { last: { inputTokens: 100, cachedInputTokens: 60, outputTokens: 20, reasoningOutputTokens: 5 } },
  },
}
const done = { method: 'turn/completed', params: { turn: { status: 'completed', error: null } } }

describe('Codex as a model (9.13)', () => {
  it('streams its message and reasoning, and counts what it read from the cache', async () => {
    const { model, calls } = fakeCodex([
      { method: 'item/reasoning/summaryTextDelta', params: { itemId: 'r1', delta: 'Thinking.' } },
      { method: 'item/completed', params: { item: { type: 'reasoning', id: 'r1' } } },
      { method: 'item/agentMessage/delta', params: { itemId: 'm1', delta: 'Hel' } },
      { method: 'item/agentMessage/delta', params: { itemId: 'm1', delta: 'lo.' } },
      { method: 'item/completed', params: { item: { type: 'agentMessage', id: 'm1', text: 'Hello.' } } },
      usage,
      done,
    ])
    const result = streamText({ model, prompt: 'Hi', reasoning: 'minimal' })
    expect(await result.text).toBe('Hello.')
    expect(await result.reasoningText).toBe('Thinking.')
    expect((await result.usage).inputTokenDetails).toMatchObject({ cacheReadTokens: 60, noCacheTokens: 40 })
    // Plain chat: the chat as a transcript, Minimal as Codex's Low.
    expect(calls[0]).toMatchObject({ effort: 'low', content: [{ type: 'text' }] })
    expect(calls[0]!.work).toBeUndefined()
  })

  it('working in a folder, shows its commands and edits as calls it ran, keeping a no a no', async () => {
    const command = { type: 'commandExecution', id: 'c1', command: 'pnpm test', status: 'inProgress' }
    const edit = {
      type: 'fileChange',
      id: 'f1',
      changes: [{ path: '/dev/app/src/a.ts', kind: { type: 'update' }, diff: '@@\n-a\n+b' }],
      status: 'inProgress',
    }
    const { model } = fakeCodex(
      [
        { method: 'item/started', params: { item: command } },
        {
          method: 'item/completed',
          params: { item: { ...command, status: 'completed', aggregatedOutput: 'ok', exitCode: 0 } },
        },
        { method: 'item/started', params: { item: edit } },
        { method: 'item/completed', params: { item: { ...edit, status: 'declined' } } },
        { method: 'item/completed', params: { item: { type: 'agentMessage', id: 'm1', text: 'Done.' } } },
        done,
      ],
      ['f1'],
    )
    const work = {
      folder: '/dev/app',
      sessionId: null,
      onSession: () => {},
      approve: async () => ({ allow: true as const }),
    }
    const result = streamText({ model: model.withWork(work), prompt: 'Fix it' })
    const parts = []
    for await (const part of result.fullStream) parts.push(part)
    const calls = parts.filter((p) => p.type === 'tool-call')
    expect(
      calls.map((c) => [
        c.toolName,
        (c as { providerMetadata?: { harness?: { summary?: string } } }).providerMetadata?.harness?.summary,
      ]),
    ).toEqual([
      ['shell', 'Run `pnpm test`'],
      ['apply_patch', 'Edit src/a.ts'],
    ])
    expect(parts.filter((p) => p.type === 'tool-result').map((p) => p.toolCallId)).toEqual(['c1'])
    expect(await result.text).toBe('Done.')
  })

  it('says why a turn failed', async () => {
    const { model } = fakeCodex([
      { method: 'turn/completed', params: { turn: { status: 'failed', error: { message: 'Usage limit reached.' } } } },
    ])
    const result = streamText({ model, prompt: 'Hi', onError: () => {} })
    const errors = []
    for await (const part of result.fullStream) if (part.type === 'error') errors.push((part.error as Error).message)
    expect(errors).toEqual(['Usage limit reached.'])
  })

  it('lists its models with the thinking levels pockagent has names for', () => {
    expect(
      codexModelInfo({
        id: 'gpt-6.3-astra',
        displayName: 'GPT-6.3-Astra',
        description: 'Fast.',
        supportedReasoningEfforts: ['low', 'high', 'ultra'].map((reasoningEffort) => ({ reasoningEffort })),
      }),
    ).toMatchObject({
      providerId: 'codex',
      billing: 'plan',
      capabilities: { reasoning: true, reasoningLevels: ['low', 'high'] },
    })
  })
})

describe('Codex’s commands (9.13)', () => {
  it('takes them out of its shell wrapper, so they read, and are allowed, as what runs', () => {
    // As seen live: each command comes as `/bin/zsh -lc "…"`.
    expect(unwrapCommand(`/bin/zsh -lc "python3 -c 'p=1' && wc -l a.txt"`)).toBe("python3 -c 'p=1' && wc -l a.txt")
    expect(unwrapCommand('/bin/zsh -lc "echo \\"hi\\""')).toBe('echo "hi"')
    expect(unwrapCommand("bash -lc 'git status'")).toBe('git status')
    expect(unwrapCommand('pnpm test')).toBe('pnpm test')
  })
})

describe('codex app-server’s messages (9.13)', () => {
  it('answers requests, passes notifications on, and answers its approval requests', async () => {
    const sent: unknown[] = []
    let deliver: (line: string) => void = () => {}
    const codex = connectOver(
      (line) => sent.push(JSON.parse(line)),
      (onLine) => (deliver = onLine),
      () => {},
    )
    const seen: string[] = []
    codex.onNotification((method) => seen.push(method))
    codex.onRequest(async (method) => ({ decision: method.includes('Approval') ? 'accept' : 'decline' }))
    const answer = codex.request('model/list', {})
    deliver(JSON.stringify({ id: 1, result: { data: [] } }))
    expect(await answer).toEqual({ data: [] })
    deliver(JSON.stringify({ method: 'turn/started', params: {} }))
    deliver(JSON.stringify({ id: 7, method: 'item/commandExecution/requestApproval', params: { itemId: 'c1' } }))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(seen).toEqual(['turn/started'])
    expect(sent.at(-1)).toEqual({ id: 7, result: { decision: 'accept' } })
    // It went away: what's still waiting fails, saying why.
    const waiting = codex.request('turn/start', {})
    codex.closed('Codex stopped.')
    await expect(waiting).rejects.toThrow('Codex stopped.')
  })
})
