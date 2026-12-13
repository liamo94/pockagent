/**
 * An MCP client (9.6): how pockagent talks to an MCP server. The Model Context Protocol is JSON-RPC
 * 2.0: each side sends JSON messages, a request carries an `id` and gets a response with the same
 * one, and a notification has no `id` and gets none. Over stdio, each message is one line.
 *
 * A session goes:
 *   1. `initialize`: we say which protocol version and features we speak; the server answers with
 *      its own, its name, and what it offers (tools, resources, prompts).
 *   2. `notifications/initialized`: we're ready.
 *   3. `tools/list`, page by page: each tool's name, description and JSON Schema for its input.
 *   4. `tools/call` with a tool's name and arguments, whenever the model asks for one.
 * The server can send `notifications/tools/list_changed` when its tools change, and requests of its
 * own (`ping`). See docs/concepts/mcp.md.
 */

/** The protocol version we ask for. A server answers with the one it speaks, older if it must. */
export const PROTOCOL_VERSION = '2025-06-18'

/** How long starting up, or listing tools, may take before the server counts as broken. */
const SETUP_TIMEOUT_MS = 30_000

/** A JSON-RPC message, one line on the wire. */
export type JsonRpcMessage = {
  jsonrpc: '2.0'
  id?: number | string
  method?: string
  params?: unknown
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

/** How messages reach the server and come back: its stdin and stdout here, HTTP later (9.7). */
export interface Transport {
  send(message: JsonRpcMessage): void
  /** Each message the server sends. */
  onMessage(listener: (message: JsonRpcMessage) => void): void
  /** The server went away, with why (its exit, and the end of what it printed). */
  onClose(listener: (reason: string) => void): void
  close(): Promise<void>
}

/** A tool as a server describes it in `tools/list`. */
export interface McpToolDefinition {
  name: string
  title?: string
  description?: string
  inputSchema: Record<string, unknown>
  /** Hints about what it does (`readOnlyHint`, `destructiveHint`). pockagent asks first either way. */
  annotations?: Record<string, unknown>
}

/** One piece of what a tool returned. */
export type McpContent =
  | { type: 'text'; text: string }
  | { type: 'image' | 'audio'; data: string; mimeType: string }
  | { type: 'resource'; resource: { uri: string; mimeType?: string; text?: string; blob?: string } }
  | { type: 'resource_link'; uri: string; name?: string; description?: string }

/** What `tools/call` comes back with. `isError` is the tool failing, as opposed to the call. */
export interface McpCallResult {
  content?: McpContent[]
  structuredContent?: unknown
  isError?: boolean
}

/** What the server said about itself in `initialize`. */
export interface McpServerHello {
  protocolVersion: string
  serverInfo?: { name?: string; version?: string }
  capabilities?: { tools?: { listChanged?: boolean } }
  /** How to use its tools, in its own words, for the model. */
  instructions?: string
}

/** An error the server sent back for a request. */
export class McpError extends Error {
  constructor(
    message: string,
    readonly code: number,
  ) {
    super(message)
  }
}

export class McpClient {
  private nextId = 1
  private pending = new Map<
    number,
    { resolve: (result: unknown) => void; reject: (error: Error) => void; timer?: ReturnType<typeof setTimeout> }
  >()
  private closed: string | null = null
  private toolsChanged = new Set<() => void>()
  private closeListeners = new Set<(reason: string) => void>()

  constructor(
    private readonly transport: Transport,
    private readonly client: { name: string; version: string },
  ) {
    transport.onMessage((message) => this.received(message))
    transport.onClose((reason) => {
      this.closed = reason
      for (const { reject, timer } of this.pending.values()) {
        clearTimeout(timer)
        reject(new Error(reason))
      }
      this.pending.clear()
      for (const listener of this.closeListeners) listener(reason)
    })
  }

  /** Steps 1 and 2: says hello, and resolves to what the server said about itself. */
  async connect(): Promise<McpServerHello> {
    const hello = (await this.request(
      'initialize',
      { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: this.client },
      { timeoutMs: SETUP_TIMEOUT_MS },
    )) as McpServerHello
    this.notify('notifications/initialized')
    return hello
  }

  /** Step 3: every tool the server offers, following its pages. */
  async listTools(): Promise<McpToolDefinition[]> {
    const tools: McpToolDefinition[] = []
    let cursor: string | undefined
    do {
      const page = (await this.request('tools/list', cursor ? { cursor } : {}, { timeoutMs: SETUP_TIMEOUT_MS })) as {
        tools?: McpToolDefinition[]
        nextCursor?: string
      }
      tools.push(...(page.tools ?? []))
      cursor = page.nextCursor
    } while (cursor)
    return tools
  }

  /**
   * Step 4: runs a tool. Stopping (`signal`) tells the server to give up on it
   * (`notifications/cancelled`) and rejects at once. No time limit otherwise: a tool can take long.
   */
  callTool(name: string, args: unknown, signal?: AbortSignal): Promise<McpCallResult> {
    return this.request('tools/call', { name, arguments: args ?? {} }, { signal }) as Promise<McpCallResult>
  }

  /** Calls `listener` when the server says its tools changed. */
  onToolsChanged(listener: () => void): void {
    this.toolsChanged.add(listener)
  }

  /** Calls `listener` when the server goes away. */
  onClose(listener: (reason: string) => void): void {
    this.closeListeners.add(listener)
  }

  close(): Promise<void> {
    return this.transport.close()
  }

  private request(
    method: string,
    params: unknown,
    { timeoutMs, signal }: { timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<unknown> {
    if (this.closed) return Promise.reject(new Error(this.closed))
    if (signal?.aborted) return Promise.reject(signal.reason as Error)
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const done = (): void => {
        clearTimeout(entry.timer)
        signal?.removeEventListener('abort', stop)
        this.pending.delete(id)
      }
      const stop = (): void => {
        done()
        this.notify('notifications/cancelled', { requestId: id, reason: 'The user stopped it.' })
        reject(signal!.reason as Error)
      }
      const entry = {
        resolve: (result: unknown) => {
          done()
          resolve(result)
        },
        reject: (error: Error) => {
          done()
          reject(error)
        },
        timer: timeoutMs
          ? setTimeout(
              () => entry.reject(new Error(`It didn’t answer ${method} within ${timeoutMs / 1000} seconds.`)),
              timeoutMs,
            )
          : undefined,
      }
      signal?.addEventListener('abort', stop, { once: true })
      this.pending.set(id, entry)
      this.transport.send({ jsonrpc: '2.0', id, method, ...(params !== undefined && { params }) })
    })
  }

  private notify(method: string, params?: unknown): void {
    if (!this.closed) this.transport.send({ jsonrpc: '2.0', method, ...(params !== undefined && { params }) })
  }

  private received(message: JsonRpcMessage): void {
    // A response to one of ours.
    if (message.id !== undefined && !message.method) {
      const entry = this.pending.get(Number(message.id))
      if (!entry) return
      if (message.error) entry.reject(new McpError(message.error.message, message.error.code))
      else entry.resolve(message.result)
      return
    }
    // A request from the server. We answer `ping`, and say we don't do the rest (sampling, roots).
    if (message.id !== undefined && message.method) {
      if (message.method === 'ping') this.transport.send({ jsonrpc: '2.0', id: message.id, result: {} })
      else {
        this.transport.send({
          jsonrpc: '2.0',
          id: message.id,
          error: { code: -32601, message: `pockagent doesn’t support ${message.method}.` },
        })
      }
      return
    }
    if (message.method === 'notifications/tools/list_changed') for (const listener of this.toolsChanged) listener()
  }
}
