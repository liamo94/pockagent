import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { streamText } from 'ai'
import { z } from 'zod'
import { defineTool } from '../../tools/tool'
import type { HarnessAnswer, HarnessCall, HarnessWork } from '../work'
import { codexModel } from './cli'
import type { CodexModel } from './model'

/**
 * Codex reaching our tools (15.12), end to end: a stand-in for `codex app-server` that does what
 * 0.179 did live. It reads our server from the thread's config, calls each tool it's told to over
 * HTTP with the token and its own call id (`_meta.callId`), and says so in its notifications, as
 * the real one does, a search first if asked.
 */
const FAKE = `
import { createInterface } from 'node:readline'
import { appendFileSync } from 'node:fs'
const say = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
const note = (method, params) => say({ method, params })
const plan = JSON.parse(process.env.FAKE_PLAN)
let server
createInterface({ input: process.stdin }).on('line', async (line) => {
  const m = JSON.parse(line)
  if (m.id === undefined) return
  if (m.method === 'thread/start' || m.method === 'thread/resume' || m.method === 'thread/fork') {
    server = m.params.config?.mcp_servers?.pockagent
    appendFileSync(process.env.FAKE_OUT, JSON.stringify({ server, method: m.method, threadId: m.params.threadId, approvalPolicy: m.params.approvalPolicy, approvalsReviewer: m.params.approvalsReviewer, sandbox: m.params.sandbox, ephemeral: m.params.ephemeral }) + '\\n')
    return say({ id: m.id, result: { thread: { id: 'th1' } } })
  }
  if (m.method === 'config/read') return say({ id: m.id, result: { config: {} } })
  if (m.method === 'review/start' || m.method === 'turn/start')
    appendFileSync(process.env.FAKE_OUT + '.turns', JSON.stringify({ method: m.method, target: m.params.target, input: m.params.input }) + '\\n')
  // Codex's own review, as 0.179 did it live: in review mode, the findings as one message at the end.
  if (m.method === 'review/start') {
    say({ id: m.id, result: { turn: { id: 'rv1' } } })
    note('item/completed', { item: { type: 'enteredReviewMode', id: 'r0', review: 'current changes' } })
    if (plan.reviewFails) {
      note('turn/completed', { turn: { status: 'failed', error: { message: 'Usage limit reached.' } } })
      return
    }
    note('item/completed', { item: { type: 'exitedReviewMode', id: 'r1', review: 'Found a bug.' } })
    note('item/completed', { item: { type: 'agentMessage', id: 'rm', text: 'Found a bug.' } })
    note('turn/completed', { turn: { status: 'completed', error: null } })
    return
  }
  if (m.method !== 'turn/start') return say({ id: m.id, result: {} })
  say({ id: m.id, result: { turn: { id: 'tu1' } } })
  if (plan.subagent) {
    // A subagent's thread (multi_agent): its words, its command and its turn's end come here too.
    const sub = (method, params) => note(method, { threadId: 'child', ...params })
    sub('item/completed', { item: { type: 'agentMessage', id: 'sm1', text: 'From the subagent.' } })
    const command = { type: 'commandExecution', id: 'exec-sub', command: 'echo sub', status: 'completed', aggregatedOutput: 'sub' }
    sub('item/started', { item: command })
    sub('item/completed', { item: command })
    sub('thread/tokenUsage/updated', { tokenUsage: { total: {}, last: {} } })
    sub('turn/completed', { turn: { status: 'completed', error: null } })
  }
  if (plan.search) {
    const search = { type: 'webSearch', id: 'w1', query: 'news', status: 'completed' }
    note('item/started', { item: search })
    note('item/completed', { item: search })
  }
  for (const [i, call] of plan.calls.entries()) {
    const id = 'exec-' + i
    const item = { type: 'mcpToolCall', id, server: 'pockagent', tool: call.tool, arguments: call.arguments, status: 'inProgress' }
    note('item/started', { item })
    const response = await fetch(server.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...server.http_headers },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: call.tool, arguments: call.arguments, _meta: { callId: id } } }),
    })
    const { result } = await response.json()
    note('item/completed', { item: { ...item, status: 'completed', result } })
  }
  note('item/completed', { item: { type: 'agentMessage', id: 'm1', text: 'Done.' } })
  note('turn/completed', { turn: { status: 'completed', error: null } })
})
`

describe('Codex with our tools (15.12)', () => {
  let dir: string
  let path: string
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'codex-ours-'))
    path = join(dir, 'codex')
    writeFileSync(path, `#!${process.execPath}\n${FAKE}`)
    chmodSync(path, 0o755)
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  const echo = defineTool({
    name: 'echo',
    description: 'Says the text back.',
    inputSchema: z.object({ text: z.string() }),
    needsApproval: false,
    asksAfterOutside: true,
    execute: async ({ text }: { text: string }) => ({ said: text }),
  })

  /**
   * One reply with `plan`'s calls, in plain chat or at `work`: the reply's parts, what was asked and
   * Codex's settings.
   */
  async function reply(
    plan: object,
    answer: (call: HarnessCall) => { allow: boolean; reason?: string },
    work?: Partial<HarnessWork>,
    prompt = 'Echo hi',
  ) {
    const out = join(dir, `out-${Math.random()}`)
    process.env.FAKE_PLAN = JSON.stringify(plan)
    process.env.FAKE_OUT = out
    const asked: HarnessCall[] = []
    const approve = async (call: HarnessCall): Promise<HarnessAnswer> => {
      asked.push(call)
      const said = answer(call)
      return said.allow ? { allow: true } : { allow: false, ...(said.reason && { reason: said.reason }) }
    }
    const codex = codexModel({ path, account: '' }, 'gpt-6.3-astra') as CodexModel
    const model = work
      ? codex.withWork({ folder: dir, sessionId: null, onSession: () => {}, approve, tools: [echo], ...work })
      : codex.withWeb({ search: false, fetch: false, tools: [echo], approve })
    const parts = []
    for await (const part of streamText({ model, prompt }).fullStream) parts.push(part)
    // The last thread it started or resumed: at work, a throwaway one for our hooks' trust comes first.
    const seen = JSON.parse(readFileSync(out, 'utf8').trim().split('\n').at(-1)!) as {
      server: { url: string; http_headers: Record<string, string>; default_tools_approval_mode: string }
      method: string
      threadId?: string
      approvalPolicy: string
      approvalsReviewer: string
      sandbox?: string
      ephemeral?: boolean
    }
    const turns = readFileSync(`${out}.turns`, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { method: string; target?: unknown; input?: { text: string }[] })
    return { parts, asked, seen, turns }
  }

  it('gives Codex our server for the reply, and shows its calls by their own names', async () => {
    const { parts, asked, seen } = await reply({ calls: [{ tool: 'echo', arguments: { text: 'hi' } }] }, () => ({
      allow: true,
    }))
    // You answer its approvals, not Codex's own reviewer (#552).
    expect(seen).toMatchObject({ method: 'thread/start', approvalsReviewer: 'user' })
    expect(seen.server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
    expect(seen.server.http_headers.Authorization).toMatch(/^Bearer .{40,}$/)
    // Codex asks nothing; pockagent does.
    expect(seen.server.default_tools_approval_mode).toBe('approve')
    // Quiet (no card) before any outside text, as for Claude Code.
    expect(asked).toEqual([expect.objectContaining({ toolCallId: 'exec-0', toolName: 'echo', allowed: 'no-ask' })])
    expect(asked[0]!.outsideRead).toBeUndefined()
    const call = parts.find((p) => p.type === 'tool-call')
    expect(call).toMatchObject({ toolCallId: 'exec-0', toolName: 'echo', input: { text: 'hi' } })
    const result = parts.find((p) => p.type === 'tool-result')
    expect(result).toMatchObject({ toolCallId: 'exec-0', toolName: 'echo', output: '{"said":"hi"}' })
  })

  it('gives it again on resume at work, in the Default mode, and still asks by our rules (15.12 review)', async () => {
    const { asked, seen, parts } = await reply(
      { calls: [{ tool: 'echo', arguments: { text: 'hi' } }] },
      () => ({ allow: true }),
      { sessionId: 'th0' },
    )
    expect(seen).toMatchObject({ method: 'thread/resume', approvalPolicy: 'untrusted', approvalsReviewer: 'user' })
    expect(seen.server.default_tools_approval_mode).toBe('approve')
    expect(asked).toEqual([expect.objectContaining({ toolCallId: 'exec-0', toolName: 'echo' })])
    expect(parts.find((p) => p.type === 'tool-result')).toMatchObject({ toolCallId: 'exec-0', output: '{"said":"hi"}' })
  })

  it('answers a side question (/btw) in a throwaway fork of the thread that only reads', async () => {
    const { seen } = await reply({ calls: [] }, () => ({ allow: true }), {
      sessionId: 'th0',
      aside: true,
      editsOnly: { files: [] },
    })
    expect(seen).toMatchObject({
      method: 'thread/fork',
      threadId: 'th0',
      approvalPolicy: 'never',
      sandbox: 'read-only',
      ephemeral: true,
    })
  })

  it('does /code-review as Codex’s own review, then what you typed after it, in one reply', async () => {
    const { parts, turns } = await reply({ calls: [] }, () => ({ allow: true }), {}, '/code-review mind the loop')
    // The folder isn't in git, so there's nothing to compare a branch with: the changes, as Codex has them.
    expect(turns.map((t) => [t.method, t.target ?? t.input?.[0]?.text])).toEqual([
      ['review/start', { type: 'uncommittedChanges' }],
      ['turn/start', 'mind the loop'],
    ])
    const text = parts.flatMap((p) => (p.type === 'text-delta' ? [p.text] : [])).join('')
    expect(text).toBe('Found a bug.Done.')
    expect(parts.filter((p) => p.type === 'finish')).toHaveLength(1)
  })

  it('ends with a failed review’s error, and doesn’t send what you typed after it (stack review)', async () => {
    const { parts, turns } = await reply(
      { calls: [], reviewFails: true },
      () => ({ allow: true }),
      {},
      '/code-review mind the loop',
    )
    expect(turns.map((t) => t.method)).toEqual(['review/start'])
    expect(parts.find((p) => p.type === 'error')).toMatchObject({ error: { message: 'Usage limit reached.' } })
  })

  it('reviews a branch against its pull request’s base, not main (final stack review)', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'codex-review-base-'))
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=T', ...args], { cwd: repo })
    git('init', '-q', '-b', 'main')
    writeFileSync(join(repo, 'a.txt'), 'a\n')
    git('add', '.')
    git('commit', '-qm', 'a')
    git('switch', '-qc', 'feature')
    writeFileSync(join(repo, 'b.txt'), 'b\n')
    git('add', '.')
    git('commit', '-qm', 'b')
    git('switch', '-qc', 'fix')
    writeFileSync(join(repo, 'c.txt'), 'c\n')
    git('add', '.')
    git('commit', '-qm', 'c')
    const { turns } = await reply(
      { calls: [] },
      () => ({ allow: true }),
      { folder: repo, reviewBase: async () => 'feature' },
      '/code-review',
    )
    expect(turns[0]).toMatchObject({ method: 'review/start', target: { type: 'baseBranch', branch: 'feature' } })
    rmSync(repo, { recursive: true, force: true })
  })

  it('sends anything else as a turn, /code-review only at work', async () => {
    const { turns } = await reply({ calls: [] }, () => ({ allow: true }), undefined, '/code-review')
    expect(turns.map((t) => t.method)).toEqual(['turn/start'])
  })

  it('a subagent’s turn ending doesn’t end the reply, and its words aren’t the reply’s (15.12 review)', async () => {
    const { parts } = await reply({ subagent: true, calls: [{ tool: 'echo', arguments: { text: 'hi' } }] }, () => ({
      allow: true,
    }))
    const text = parts.flatMap((p) => (p.type === 'text-delta' ? [p.text] : [])).join('')
    expect(text).toBe('Done.')
    // The reply went on after it: its own call ran, and the subagent's command shows as a call.
    expect(parts.some((p) => p.type === 'tool-result' && p.toolCallId === 'exec-0')).toBe(true)
    expect(parts.some((p) => p.type === 'tool-call' && p.toolCallId === 'exec-sub')).toBe(true)
    expect(parts.filter((p) => p.type === 'finish')).toHaveLength(1)
  })

  it('asks after a search, and a no keeps its no with why', async () => {
    const { parts, asked } = await reply(
      { search: true, calls: [{ tool: 'echo', arguments: { text: 'hi' } }] },
      () => ({ allow: false, reason: 'not now' }),
    )
    expect(asked).toEqual([expect.objectContaining({ toolCallId: 'exec-0', outsideRead: true })])
    // Shown as said no to, so no result of its own.
    expect(parts.some((p) => p.type === 'tool-result' && p.toolCallId === 'exec-0')).toBe(false)
  })
})
