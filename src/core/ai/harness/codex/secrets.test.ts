import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { streamText } from 'ai'
import { SECRET_ANSWER } from '@shared/secret-request'
import type { HarnessAnswer, HarnessCall, HarnessWork } from '../work'
import { codexModel } from './cli'
import type { CodexModel } from './model'

/**
 * A secret for Codex (15.12b), end to end: a stand-in for `codex app-server` that does what 0.179
 * did live. It lists the thread's hooks with their hashes and trusts those it's told to, then for
 * each call says its hook started and runs the hook's own command (our `curl`) with the call on
 * stdin, as the real one does, before running the call and again after it.
 */
const FAKE = `
import { createInterface } from 'node:readline'
import { appendFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
const say = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
const note = (method, params) => say({ method, params })
const log = (entry) => appendFileSync(process.env.FAKE_OUT, JSON.stringify(entry) + '\\n')
const plan = JSON.parse(process.env.FAKE_PLAN)
let server, hooks, state
const hash = (event) => 'hash-' + event + '-' + hooks[event][0].hooks[0].command.length
const keyOf = { PreToolUse: 'flags:pre_tool_use:0:0', PostToolUse: 'flags:post_tool_use:0:0' }
const hook = (event, id, name, input) => {
  note('hook/started', { run: { id: keyOf[event] + ':' + id, eventName: event === 'PreToolUse' ? 'preToolUse' : 'postToolUse' } })
  const body = JSON.stringify({ hook_event_name: event, tool_name: name, tool_input: input, tool_use_id: id })
  try {
    const out = execSync(hooks[event][0].hooks[0].command, { input: body, encoding: 'utf8' })
    return JSON.parse(out || '{}')
  } catch {
    return { failed: true }
  }
}
createInterface({ input: process.stdin }).on('line', async (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  if (m.method === 'thread/start') {
    hooks = m.params.config?.hooks
    if (m.params.ephemeral) {
      log({ probe: { cwd: m.params.cwd, projects: m.params.config?.projects } })
      return say({ id: m.id, result: { thread: { id: 'probe' } } })
    }
    server = m.params.config?.mcp_servers?.pockagent
    state = hooks?.state ?? {}
    log({ features: m.params.config?.features, state })
    return say({ id: m.id, result: { thread: { id: 'th1' } } })
  }
  if (m.method === 'hooks/list') {
    const listed = Object.entries(keyOf).filter(([event]) => hooks?.[event]).map(([event, key]) => ({
      key, eventName: event === 'PreToolUse' ? 'preToolUse' : 'postToolUse', source: 'sessionFlags', enabled: true,
      handlerType: 'command', command: hooks[event][0].hooks[0].command, currentHash: hash(event),
      trustStatus: m.params.threadId === 'th1' && state?.[key]?.trusted_hash === hash(event) ? 'trusted' : 'untrusted',
    }))
    return say({ id: m.id, result: { data: [{ cwd: '/', hooks: listed, warnings: [], errors: [] }] } })
  }
  if (m.method === 'config/read') return say({ id: m.id, result: { config: {} } })
  if (m.method !== 'turn/start') return say({ id: m.id, result: {} })
  say({ id: m.id, result: { turn: { id: 'tu1' } } })
  let secret = ''
  for (const [i, step] of plan.entries()) {
    const id = 'call_' + i
    if (step.tool) {
      const pre = hook('PreToolUse', id, 'mcp__pockagent__' + step.tool, step.arguments)
      log({ id, pre })
      if (pre.failed || pre.hookSpecificOutput) continue
      const item = { type: 'mcpToolCall', id, server: 'pockagent', tool: step.tool, arguments: step.arguments, status: 'inProgress' }
      note('item/started', { item })
      const response = await fetch(server.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...server.http_headers },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: step.tool, arguments: step.arguments, _meta: { callId: id } } }),
      })
      const { result } = await response.json()
      const text = result.content?.[0]?.text ?? ''
      secret = text.match(/Name (\\S+) in/)?.[1] ?? secret
      log({ id, result: text })
      note('item/completed', { item: { ...item, status: 'completed', result } })
    } else {
      const command = step.command.replaceAll('$SECRET', secret)
      const pre = hook('PreToolUse', id, 'Bash', { command })
      log({ id, pre })
      if (pre.failed || pre.hookSpecificOutput) continue
      const item = { type: 'commandExecution', id, command, status: 'inProgress' }
      note('item/started', { item })
      let output
      try { output = execSync(command, { encoding: 'utf8', shell: '/bin/sh' }) } catch { output = 'failed' }
      hook('PostToolUse', id, 'Bash', { command })
      await new Promise((resolve) => setTimeout(resolve, 20))
      let after
      try { after = execSync(command, { encoding: 'utf8', shell: '/bin/sh', stdio: ['ignore', 'pipe', 'ignore'] }) } catch { after = 'failed' }
      log({ id, output, after })
      note('item/completed', { item: { ...item, status: 'completed', aggregatedOutput: output } })
    }
  }
  note('item/completed', { item: { type: 'agentMessage', id: 'm1', text: 'Done.' } })
  note('turn/completed', { turn: { status: 'completed', error: null } })
})
`

describe('Codex with a secret (15.12b)', () => {
  let dir: string
  let path: string
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'codex-secret-'))
    path = join(dir, 'codex')
    writeFileSync(path, `#!${process.execPath}\n${FAKE}`)
    chmodSync(path, 0o755)
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  /** One reply at work in Full access with `plan`'s steps: what was asked, and what Codex saw. */
  async function reply(plan: object[], answer: (call: HarnessCall) => HarnessAnswer, codex = path) {
    const out = join(dir, `out-${Math.random()}`)
    process.env.FAKE_PLAN = JSON.stringify(plan)
    process.env.FAKE_OUT = out
    const asked: HarnessCall[] = []
    const work: HarnessWork = {
      folder: dir,
      sessionId: null,
      onSession: () => {},
      mode: 'full',
      approve: async (call) => {
        asked.push(call)
        return answer(call)
      },
    }
    const model = (codexModel({ path: codex, account: '' }, 'gpt-6.3-astra') as CodexModel).withWork(work)
    for await (const part of streamText({ model, prompt: 'Publish it' }).fullStream) void part
    const seen = readFileSync(out, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>)
    return { asked, seen }
  }

  const ask = { tool: 'request_secret', arguments: { label: 'npm one-time password', reason: 'to publish' } }
  const give = (call: HarnessCall): HarnessAnswer =>
    call.toolName === 'request_secret' ? { allow: true, answers: { [SECRET_ANSWER]: ['123456'] } } : { allow: true }

  it('trusts our hooks by their hash, and a command naming the secret reads it only once you allow it', async () => {
    const { asked, seen } = await reply([ask, { command: 'cat "$SECRET"' }, { command: 'echo after' }], give)
    // Hooks on for this thread, trusted by the hashes Codex gave for them, and nothing else trusted.
    expect(seen.find((entry) => 'state' in entry)).toMatchObject({
      features: { hooks: true },
      state: {
        'flags:pre_tool_use:0:0': { trusted_hash: expect.stringMatching(/^hash-PreToolUse-/) },
        'flags:post_tool_use:0:0': { trusted_hash: expect.stringMatching(/^hash-PostToolUse-/) },
      },
    })
    expect(asked.map((call) => [call.toolName, call.readsSecret ?? false, call.allowed])).toEqual([
      ['request_secret', false, undefined],
      // Full access, and still asked: it names the secret.
      ['shell', true, undefined],
    ])
    const secret = seen.find((entry) => entry.id === 'call_0' && 'result' in entry)
    expect(secret?.result).toMatch(/^The user gave npm one-time password\. Name \S+ in/)
    // There while it ran, gone straight after.
    expect(seen.find((entry) => entry.id === 'call_1' && 'output' in entry)).toMatchObject({
      output: '123456',
      after: 'failed',
    })
    // A command that names no secret goes without a card.
    expect(seen.find((entry) => entry.id === 'call_2' && 'output' in entry)).toMatchObject({ output: 'after\n' })
  })

  it('learns our hooks’ trust once for each Codex, away from the folder, which may be a fork’s (15.12 review)', async () => {
    const other = mkdtempSync(join(tmpdir(), 'codex-secret-'))
    try {
      const copy = join(other, 'codex')
      writeFileSync(copy, `#!${process.execPath}\n${FAKE}`)
      chmodSync(copy, 0o755)
      const first = await reply([{ command: 'echo one' }], give, copy)
      const second = await reply([{ command: 'echo two' }], give, copy)
      const probes = (seen: Record<string, unknown>[]) => seen.filter((entry) => 'probe' in entry)
      const [{ probe }] = probes(first.seen) as [{ probe: { cwd: string; projects: Record<string, unknown> } }]
      // Not in the folder you work in, and marked untrusted: a fork's .codex/config.toml stays out.
      expect(probe.cwd).not.toBe(dir)
      expect(probe.projects).toEqual({ [probe.cwd]: { trust_level: 'untrusted' } })
      expect(probes(second.seen)).toEqual([])
      // And the second reply's hooks are trusted all the same.
      expect(second.seen.find((entry) => 'state' in entry)).toMatchObject({
        state: { 'flags:pre_tool_use:0:0': { trusted_hash: expect.stringMatching(/^hash-/) } },
      })
    } finally {
      rmSync(other, { recursive: true, force: true })
    }
  })

  it('never writes the file for a command you say no to', async () => {
    const { seen } = await reply([ask, { command: 'cat "$SECRET"' }], (call) =>
      call.toolName === 'request_secret' ? give(call) : { allow: false, reason: 'not that one' },
    )
    expect(seen.find((entry) => entry.id === 'call_1')).toMatchObject({
      pre: {
        hookSpecificOutput: {
          permissionDecision: 'deny',
          permissionDecisionReason: expect.stringMatching(/not that one/),
        },
      },
    })
    expect(seen.some((entry) => entry.id === 'call_1' && 'output' in entry)).toBe(false)
  })

  it('refuses a post its hook didn’t make (the model’s own curl, say)', async () => {
    // A command that posts a made-up call to our hook, as the model's commands could.
    const forge =
      '/usr/bin/curl -sS -H "Authorization: Bearer $POCKAGENT_HOOK_TOKEN" --data-binary ' +
      '\'{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"ls"},"tool_use_id":"forged"}\' ' +
      '"$POCKAGENT_HOOK_URL"'
    const { seen } = await reply([{ command: forge }], give)
    expect(
      JSON.parse(seen.find((entry) => entry.id === 'call_0' && 'output' in entry)!.output as string),
    ).toMatchObject({
      hookSpecificOutput: { permissionDecisionReason: 'pockagent couldn’t match this call to Codex’s.' },
    })
  })
})
