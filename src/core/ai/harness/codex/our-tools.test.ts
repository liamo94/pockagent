import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { streamText } from 'ai'
import { z } from 'zod'
import { defineTool } from '../../tools/tool'
import type { HarnessCall } from '../work'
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
  if (m.method === 'thread/start') {
    server = m.params.config?.mcp_servers?.pockagent
    appendFileSync(process.env.FAKE_OUT, JSON.stringify({ server }) + '\\n')
    return say({ id: m.id, result: { thread: { id: 'th1' } } })
  }
  if (m.method === 'config/read') return say({ id: m.id, result: { config: {} } })
  if (m.method !== 'turn/start') return say({ id: m.id, result: {} })
  say({ id: m.id, result: { turn: { id: 'tu1' } } })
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

  /** One plain chat reply with `plan`'s calls: the reply's parts, what was asked and Codex's settings. */
  async function reply(plan: object, answer: (call: HarnessCall) => { allow: boolean; reason?: string }) {
    const out = join(dir, `out-${Math.random()}`)
    process.env.FAKE_PLAN = JSON.stringify(plan)
    process.env.FAKE_OUT = out
    const asked: HarnessCall[] = []
    const model = (codexModel({ path, account: '' }, 'gpt-6.3-astra') as CodexModel).withWeb({
      search: false,
      fetch: false,
      tools: [echo],
      approve: async (call) => {
        asked.push(call)
        const said = answer(call)
        return said.allow ? { allow: true } : { allow: false, ...(said.reason && { reason: said.reason }) }
      },
    })
    const parts = []
    for await (const part of streamText({ model, prompt: 'Echo hi' }).fullStream) parts.push(part)
    const seen = JSON.parse(readFileSync(out, 'utf8').trim()) as {
      server: { url: string; http_headers: Record<string, string>; default_tools_approval_mode: string }
    }
    return { parts, asked, seen }
  }

  it('gives Codex our server for the reply, and shows its calls by their own names', async () => {
    const { parts, asked, seen } = await reply({ calls: [{ tool: 'echo', arguments: { text: 'hi' } }] }, () => ({
      allow: true,
    }))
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
