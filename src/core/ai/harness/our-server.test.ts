import { request } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { defineTool, type Tool } from '../tools/tool'
import { howOursAsk, serveOurTools, type OurAsk, type OurServer } from './our-server'

describe('howOursAsk', () => {
  it('lets ours that never ask go, and asks every time for a call its tool asks about', async () => {
    const tool = {
      name: 'start_chat',
      description: 'Starts a chat.',
      inputSchema: {} as never,
      needsApproval: false,
      asksAfterOutside: true,
      asksFor: (input: Record<string, unknown>) => (input.model ? 'Start a chat (in Codex, with Full access)' : false),
      execute: async () => 'started',
    }
    expect(await howOursAsk({ ...tool, asksAfterOutside: false }, {})).toEqual({
      goes: true,
      quiet: true,
      always: false,
    })
    expect(await howOursAsk(tool, {})).toEqual({ goes: false, quiet: true, always: false })
    expect(await howOursAsk(tool, { model: 'Codex' })).toEqual({
      goes: false,
      quiet: false,
      always: true,
      summary: 'Start a chat (in Codex, with Full access)',
    })
  })
})

/** One HTTP request to the server: its status and its JSON, if any. */
function post(
  server: Pick<OurServer, 'url'>,
  body: unknown,
  headers: Record<string, string> = {},
  method = 'POST',
): Promise<{ status: number; json: unknown }> {
  return new Promise((resolve, reject) => {
    const sent = request(server.url, { method, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (chunk: string) => (text += chunk))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, json: text ? JSON.parse(text) : null }))
    })
    sent.on('error', reject)
    sent.end(body === undefined ? undefined : JSON.stringify(body))
  })
}

describe('serveOurTools (15.12)', () => {
  const echo = defineTool({
    name: 'echo',
    description: 'Says the text back.',
    inputSchema: z.object({ text: z.string() }),
    needsApproval: false,
    execute: async ({ text }: { text: string }, { reply }) => ({ said: text, reply }),
  })
  const opened: OurServer[] = []
  afterEach(() => opened.splice(0).forEach((s) => s.close()))
  const start = async (tools: Tool[], ask: OurAsk = async () => ({ allow: true }), signal?: AbortSignal) => {
    const server = await serveOurTools(tools, {
      signal: signal ?? new AbortController().signal,
      reply: { chatId: 'c1', messageId: 'm1' },
      ask,
    })
    opened.push(server!)
    return { server: server!, auth: { authorization: `Bearer ${server!.token}` } }
  }

  it('passes a tool the ID Codex gave its call, as hand_off reports on that call’s row', async () => {
    const ids: (string | undefined)[] = []
    const who = defineTool({
      name: 'who',
      description: 'Says its call.',
      inputSchema: z.object({}),
      needsApproval: false,
      execute: async (_input: object, { toolCallId }) => (ids.push(toolCallId), 'ok'),
    })
    const { server, auth } = await start([who])
    const params = { name: 'who', arguments: {}, _meta: { callId: 'exec-7' } }
    await post(server, { jsonrpc: '2.0', id: 1, method: 'tools/call', params }, auth)
    expect(ids).toEqual(['exec-7'])
  })

  it('lists and runs our tools for a request with the token, and refuses any other', async () => {
    const asked: { tool: string; input: unknown; callId: string }[] = []
    const { server, auth } = await start([echo], async ({ tool, input, callId }) => {
      asked.push({ tool: tool.name, input, callId })
      return { allow: true }
    })
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
    const init = await post(server, { jsonrpc: '2.0', id: 0, method: 'initialize', params: {} }, auth)
    // What Codex lists its tools under until the model looks them up.
    expect(init.json).toMatchObject({
      result: { capabilities: { tools: {} }, instructions: 'Tools from pockagent, the app this chat is in: echo.' },
    })
    const list = await post(server, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, auth)
    expect(list.json).toMatchObject({
      result: { tools: [{ name: 'echo', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } }] },
    })
    const called = await post(
      server,
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'echo', arguments: { text: 'hi' }, _meta: { callId: 'exec-1' } },
      },
      auth,
    )
    expect(called.json).toEqual({
      jsonrpc: '2.0',
      id: 2,
      result: { content: [{ type: 'text', text: '{"said":"hi","reply":{"chatId":"c1","messageId":"m1"}}' }] },
    })
    expect(asked).toEqual([{ tool: 'echo', input: { text: 'hi' }, callId: 'exec-1' }])
    // A notification needs no answer.
    expect((await post(server, { jsonrpc: '2.0', method: 'notifications/initialized' }, auth)).status).toBe(202)

    // No token, a wrong one, a page in a browser, or a name that only points here: refused.
    const list2 = { jsonrpc: '2.0', id: 3, method: 'tools/list' }
    expect((await post(server, list2)).status).toBe(401)
    expect((await post(server, list2, { authorization: `Bearer ${'x'.repeat(server.token.length)}` })).status).toBe(401)
    expect((await post(server, list2, { ...auth, origin: 'http://127.0.0.1' })).status).toBe(403)
    expect((await post(server, list2, { ...auth, host: `rebind.example:${new URL(server.url).port}` })).status).toBe(
      403,
    )
    // No event stream.
    expect((await post(server, undefined, auth, 'GET')).status).toBe(405)
    // JSON that isn't one request (15.12 review): refused, not thrown in pockagent.
    for (const body of [null, 1, 'x', [list2]])
      expect(await post(server, body, auth)).toEqual({
        status: 400,
        json: { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Not a request.' } },
      })
  })

  it('checks the input first, and a no goes back as an error with why', async () => {
    let asks = 0
    const { server, auth } = await start([echo], async () => {
      asks++
      return { allow: false, message: 'The user said no. Why: not now' }
    })
    const bad = await post(
      server,
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'echo', arguments: { text: 3 } } },
      auth,
    )
    expect(bad.json).toMatchObject({ result: { isError: true, content: [{ text: expect.stringContaining('text') }] } })
    const unknown = await post(
      server,
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'nope', arguments: {} } },
      auth,
    )
    expect(unknown.json).toMatchObject({ result: { isError: true } })
    expect(asks).toBe(0)
    const refused = await post(
      server,
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'echo', arguments: { text: 'hi' } } },
      auth,
    )
    expect(refused.json).toMatchObject({
      result: { isError: true, content: [{ text: 'The user said no. Why: not now' }] },
    })
    expect(asks).toBe(1)
  })

  it('stops a call still waiting when the reply stops, and closes', async () => {
    const stop = new AbortController()
    let waited: AbortSignal | undefined
    const { server, auth } = await start(
      [echo],
      (_, signal) =>
        new Promise((resolve) => {
          waited = signal
          signal.addEventListener('abort', () => resolve({ allow: false, message: 'Stopped.' }))
        }),
      stop.signal,
    )
    const pending = post(
      server,
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'echo', arguments: { text: 'hi' } } },
      auth,
    ).catch((error: Error) => error)
    await new Promise((resolve) => setTimeout(resolve, 50))
    stop.abort()
    await pending
    expect(waited?.aborted).toBe(true)
    await expect(post(server, { jsonrpc: '2.0', id: 2, method: 'ping' }, auth)).rejects.toThrow()
  })

  it('answers a hook’s post on /hook with its own token, and only there (15.12b)', async () => {
    const posted: unknown[] = []
    const server = await serveOurTools([echo], {
      signal: new AbortController().signal,
      ask: async () => ({ allow: true }),
      hook: async (input) => {
        posted.push(input)
        return { hookSpecificOutput: { permissionDecision: 'deny' } }
      },
    })
    opened.push(server!)
    const hook = server!.hook!
    expect(hook.url).toBe(server!.url.replace(/\/mcp$/, '/hook'))
    expect(hook.token).not.toBe(server!.token)
    const body = { hook_event_name: 'PreToolUse', tool_use_id: 'call_1' }
    const answered = await post(hook, body, { authorization: `Bearer ${hook.token}` })
    expect(answered).toEqual({ status: 200, json: { hookSpecificOutput: { permissionDecision: 'deny' } } })
    expect(posted).toEqual([body])
    // The tools' token doesn't reach the hook, nor the hook's the tools.
    expect((await post(hook, body, { authorization: `Bearer ${server!.token}` })).status).toBe(401)
    const listing = { jsonrpc: '2.0', id: 1, method: 'tools/list' }
    expect((await post(server!, listing, { authorization: `Bearer ${hook.token}` })).status).toBe(401)
    expect(posted).toHaveLength(1)
  })

  it('has no /hook unless it was given one, and fails a hook that throws', async () => {
    const { server, auth } = await start([echo])
    expect(server.hook).toBeUndefined()
    const at = { url: server.url.replace(/\/mcp$/, '/hook') }
    expect((await post(at, {}, auth)).status).toBe(404)
    const failing = await serveOurTools([echo], {
      signal: new AbortController().signal,
      ask: async () => ({ allow: true }),
      hook: async () => {
        throw new Error('no')
      },
    })
    opened.push(failing!)
    const sent = await post(failing!.hook!, {}, { authorization: `Bearer ${failing!.hook!.token}` })
    // Codex's hook (`curl --fail`) fails, which blocks the call.
    expect(sent.status).toBe(500)
  })

  it('isn’t started without a tool, or for a reply already stopped', async () => {
    const signal = new AbortController().signal
    expect(await serveOurTools([], { signal, ask: async () => ({ allow: true }) })).toBeNull()
    const stopped = new AbortController()
    stopped.abort()
    expect(await serveOurTools([echo], { signal: stopped.signal, ask: async () => ({ allow: true }) })).toBeNull()
  })
})
