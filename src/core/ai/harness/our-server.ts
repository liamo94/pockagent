import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { z } from 'zod'
import { jsonSchemaOf, type Tool } from '../tools/tool'

/**
 * Our tools (those for your chats) for a harness that takes more tools only from an MCP server.
 * Claude Code's Agent SDK runs such a server inside pockagent (claude-code/cli.ts `ourServer`).
 * Codex (15.12) can only reach one over the network, so this is a small one on this Mac for one
 * reply: Streamable HTTP answered in plain JSON (no event stream), on 127.0.0.1 at a port of its
 * own, and refusing any request without the reply's own random token. Each call still runs
 * through pockagent's approval (`ask`) before the tool runs, as every model's do. See
 * docs/concepts/mcp.md and docs/concepts/harnesses.md.
 */

/**
 * How one of ours that a harness calls asks: it `goes` without a card (it never asks), is `quiet`
 * (no card unless the reply has read outside text), or asks `always`, whatever the mode or the
 * chat allows (Tool.asksFor), with what its card says.
 */
export async function howOursAsk(
  own: Tool,
  input: Record<string, unknown>,
): Promise<{ goes: boolean; quiet: boolean; always: boolean; summary?: string }> {
  const asked = await own.asksFor?.(input)
  const always = !!asked
  return {
    goes:
      !own.needsApproval &&
      !(typeof own.asksAfterOutside === 'function' ? own.asksAfterOutside(input) : own.asksAfterOutside) &&
      !always,
    quiet: !own.needsApproval && !always,
    always,
    ...(typeof asked === 'string' && { summary: asked }),
  }
}

/**
 * What the server asks before a call runs: yes (with the input to run with, when the answer
 * changes it: request_secret's file), or no with what the model is told.
 */
export type OurAsk = (
  call: { tool: Tool; input: Record<string, unknown>; callId: string },
  signal: AbortSignal,
) => Promise<{ allow: true; input?: Record<string, unknown> } | { allow: false; message: string }>

/**
 * A harness's hook (15.12b: Codex's, a `curl` it runs before and after each tool call), posting
 * the hook's input as JSON to `/hook`: the answer goes back as the hook's output. It has a token of
 * its own, good only there, since the hook's program and the model's commands share an environment.
 */
export type OurHook = (input: unknown, signal: AbortSignal) => Promise<unknown>

export interface OurServer {
  /** Where it is: `http://127.0.0.1:<port>/mcp`. */
  url: string
  /** The reply's token, which every request must carry as `Authorization: Bearer <token>`. */
  token: string
  /** Where a hook posts, and its token, when the server takes one. */
  hook?: { url: string; token: string }
  close(): void
}

/** The most a request may send: our tools' inputs are small. */
const MAX_BODY = 4 * 1024 * 1024

type Message = { jsonrpc?: string; id?: number | string; method?: string; params?: Record<string, unknown> }

/**
 * Starts the server for `tools` (those with a zod object for input, as Claude Code's take them).
 * Null without any. `signal` (the reply's Stop) closes it, stopping any call still running.
 */
export async function serveOurTools(
  tools: Tool[],
  options: { signal: AbortSignal; reply?: { chatId: string; messageId: string }; ask: OurAsk; hook?: OurHook },
): Promise<OurServer | null> {
  const offered = tools.filter((tool) => tool.inputSchema instanceof z.ZodObject)
  if (offered.length === 0 || options.signal.aborted) return null
  const token = randomBytes(32).toString('base64url')
  const hookToken = randomBytes(32).toString('base64url')
  const tokens = { '/mcp': Buffer.from(`Bearer ${token}`), '/hook': Buffer.from(`Bearer ${hookToken}`) }
  const running = new Set<AbortController>()
  let host = ''

  const answer = async (message: Message, stopped: AbortSignal): Promise<unknown> => {
    switch (message.method) {
      case 'initialize':
        return {
          protocolVersion: String(message.params?.protocolVersion ?? '2025-06-18'),
          capabilities: { tools: {} },
          serverInfo: { name: 'pockagent', version: '1' },
          // Codex lists a server's tools by its name and this line until the model looks them up
          // (it defers them, with tool search): without it, "mcp__pockagent" says nothing.
          instructions: `Tools from pockagent, the app this chat is in: ${offered.map((t) => t.name).join(', ')}.`,
        }
      case 'ping':
        return {}
      case 'tools/list':
        return {
          tools: offered.map((tool) => ({
            name: tool.name,
            description: tool.description,
            inputSchema: jsonSchemaOf(tool),
          })),
        }
      case 'tools/call':
        return call(message.params ?? {}, stopped)
      default:
        throw Object.assign(new Error(`pockagent doesn’t answer ${message.method}.`), { code: -32601 })
    }
  }

  const call = async (params: Record<string, unknown>, stopped: AbortSignal): Promise<unknown> => {
    const failed = (text: string) => ({ content: [{ type: 'text', text }], isError: true })
    const tool = offered.find((t) => t.name === params.name)
    if (!tool) return failed(`There’s no tool called ${String(params.name)}.`)
    // Checked against its schema first, as the Agent SDK and the agent loop do.
    const parsed = (tool.inputSchema as z.ZodType).safeParse(params.arguments ?? {})
    if (!parsed.success) return failed(`Invalid input for ${tool.name}: ${z.prettifyError(parsed.error)}`)
    const input = parsed.data as Record<string, unknown>
    // Codex says which of its calls this is, the id its row has; without it, one of our own.
    const meta = params._meta as { callId?: unknown } | undefined
    const callId = typeof meta?.callId === 'string' ? meta.callId : `pockagent-${randomBytes(6).toString('hex')}`
    const asked = await options.ask({ tool, input, callId }, stopped)
    if (!asked.allow) return failed(asked.message)
    try {
      // Codex's own ID for the call is its row's, which hand_off's worker reports on.
      const output = await tool.execute(asked.input ?? input, {
        signal: stopped,
        ...(options.reply && { reply: options.reply }),
        ...(typeof meta?.callId === 'string' && { toolCallId: callId }),
      })
      return { content: [{ type: 'text', text: typeof output === 'string' ? output : JSON.stringify(output) }] }
    } catch (error) {
      return failed(error instanceof Error ? error.message : String(error))
    }
  }

  const handle = (request: IncomingMessage, response: ServerResponse): void => {
    const refuse = (status: number): void => void response.writeHead(status).end()
    // Only Codex, from this Mac, with the token: never a page in a browser (which sends Origin),
    // nor a name that only points here (DNS rebinding), nor another process without the token.
    const auth = Buffer.from(request.headers.authorization ?? '')
    if (request.headers.origin !== undefined || request.headers.host !== host) return refuse(403)
    const path = new URL(request.url ?? '/', 'http://x').pathname
    const expected = path === '/mcp' || (path === '/hook' && options.hook) ? tokens[path] : null
    if (!expected) return refuse(404)
    if (auth.length !== expected.length || !timingSafeEqual(auth, expected)) return refuse(401)
    if (request.method === 'DELETE') return refuse(200)
    // No event stream: everything is answered as JSON.
    if (request.method !== 'POST') return refuse(405)
    const chunks: Buffer[] = []
    let size = 0
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY) {
        refuse(413)
        request.destroy()
      } else chunks.push(chunk)
    })
    request.on('end', () => {
      if (size > MAX_BODY) return
      let message: Message
      try {
        message = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Message
      } catch {
        return send(response, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not JSON.' } })
      }
      if (path === '/hook') return hooked(message, response)
      // One request as an object (15.12 review): `null` would throw here, and a batch isn't taken.
      if (typeof message !== 'object' || message === null || Array.isArray(message))
        return send(response, 400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Not a request.' } })
      // A notification (`notifications/initialized`, `notifications/cancelled`) needs no answer.
      // A cancelled call stops when its request goes away (Codex closes it), below.
      if (message.id === undefined) return refuse(202)
      // A call stops when the reply does, or when Codex gives up on it (its connection closes).
      const one = new AbortController()
      running.add(one)
      const stop = (): void => one.abort()
      options.signal.addEventListener('abort', stop, { once: true })
      response.on('close', () => {
        if (!response.writableFinished) one.abort()
      })
      void answer(message, one.signal)
        .then(
          (result) => ({ jsonrpc: '2.0', id: message.id, result }),
          (error: Error & { code?: number }) => ({
            jsonrpc: '2.0',
            id: message.id,
            error: { code: error.code ?? -32603, message: error.message },
          }),
        )
        .then((body) => {
          running.delete(one)
          options.signal.removeEventListener('abort', stop)
          if (!response.destroyed) send(response, 200, body)
        })
    })
  }

  /** A hook's input, answered with its output; a failure answers 500, which its `curl` fails on. */
  const hooked = (input: unknown, response: ServerResponse): void => {
    const one = new AbortController()
    running.add(one)
    const stop = (): void => one.abort()
    options.signal.addEventListener('abort', stop, { once: true })
    // The hook gave up (Codex's timeout, or it stopped): whatever it waits on stops too.
    response.on('close', () => {
      if (!response.writableFinished) one.abort()
    })
    void options.hook!(input, one.signal).then(
      (output) => {
        running.delete(one)
        options.signal.removeEventListener('abort', stop)
        if (!response.destroyed) send(response, 200, output ?? {})
      },
      () => {
        running.delete(one)
        options.signal.removeEventListener('abort', stop)
        if (!response.destroyed) response.writeHead(500).end()
      },
    )
  }

  const server = createServer(handle)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const { port } = server.address() as { port: number }
  host = `127.0.0.1:${port}`
  let closed = false
  const close = (): void => {
    if (closed) return
    closed = true
    for (const one of running) one.abort()
    server.close()
    server.closeAllConnections()
  }
  options.signal.addEventListener('abort', close, { once: true })
  return {
    url: `http://${host}/mcp`,
    token,
    ...(options.hook && { hook: { url: `http://${host}/hook`, token: hookToken } }),
    close,
  }
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
}
