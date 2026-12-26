import type { McpServerConfig, McpServerInfo, McpServerState, McpTransportKind } from '@shared/mcp'
import { estimateToolTokens } from '../context/estimate-tokens'
import type { Tool } from '../tools/tool'
import { McpClient, McpError, type McpToolDefinition, type Transport } from './client'
import { httpTransport, NEEDS_SIGN_IN, type HttpAuth, type HttpTransport } from './http'
import { mcpTool } from './mcp-tool'
import type { OAuth } from './oauth'
import { stdioTransport } from './stdio'
import { errorSummary, log } from '../../problems/log'

/**
 * The MCP servers you've added, on this Mac (9.6) or on the web (9.7), each started (or, on the
 * web, connected to) when it's first needed: a chat that has it sends, a tool of its own is
 * called, or Settings lists its tools. It keeps running after, and stops when you quit. One that
 * crashes is started again, a few times, waiting longer each time. One that fails to start isn't
 * tried again on every send: it waits a minute, then 5, then 15, unless you press Restart, so a
 * missing command doesn't toast each time and one that never answers doesn't hold each reply up.
 * One on the web that wants a
 * sign-in waits for it (`sign-in`). Their tools go to the ToolRegistry while they run.
 * See docs/concepts/mcp.md.
 */

/** Waits before starting a crashed server again; past the last, it waits for you (or a need). */
const RESTART_DELAYS_MS = [1_000, 5_000, 30_000]
/** A server that ran this long before it crashed starts its count of crashes again. */
const STEADY_MS = 60_000
/** Waits before a need tries a server that failed to start again; the last repeats. */
export const START_RETRY_MS = [60_000, 5 * 60_000, 15 * 60_000]

interface Running {
  config: McpServerConfig
  state: McpServerState
  error: string | null
  serverName: string | null
  client: McpClient | null
  definitions: McpToolDefinition[]
  tools: Tool[]
  /** The start in progress, so a second need waits for it rather than starting another. */
  starting: Promise<void> | null
  /** The client of the start in progress, to close if it's stopped before it's done. */
  opening: McpClient | null
  /** Crashes in a row, each soon after it started. */
  crashes: number
  /** When it last started. */
  startedAt: number
  restartTimer: ReturnType<typeof setTimeout> | null
  /** Starts that failed in a row, and when a need may try again (0: any time). */
  failedStarts: number
  retryAt: number
  /** When its last start failed. */
  failedAt: number
  /** It's being stopped on purpose, so its exit isn't a crash. */
  stopping: boolean
  /** How it's reached, once it has been. */
  transport: McpTransportKind | null
}

/** A server's secret values, from the Keychain: its environment variables, or its headers. */
export interface ServerSecrets {
  env: Record<string, string>
  headers: Record<string, string>
}

export interface McpServersDeps {
  /** The servers as Settings has them now. */
  configs: () => McpServerConfig[]
  /** A server's secret environment variables or headers, from the Keychain. */
  secrets: (serverId: string) => Promise<ServerSecrets>
  /** Something about a server changed (its state, its tools), for Settings and the chat's tools. */
  onChange: () => void
  /** A web server's sign-in, made once per server and address (oauth.ts). */
  auth?: (config: McpServerConfig) => OAuth
  /** Reaches the server; stdio or HTTP in the app, a fake in tests. */
  transport?: (config: McpServerConfig, secrets: ServerSecrets, auth?: HttpAuth) => Transport
  version?: string
  /** The time, for tests. */
  now?: () => number
}

/** A server that couldn't start, and whether signing in would fix it. */
export interface McpFailure {
  id: string
  name: string
  error: string
  signIn?: true
}

export class McpServers {
  private servers = new Map<string, Running>()
  /** Each web server's sign-in, by server, with the address it's for. */
  private auths = new Map<string, { url: string; auth: OAuth }>()

  constructor(private readonly deps: McpServersDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  /** The tools of every server that's running and on. */
  tools(): Tool[] {
    return [...this.servers.values()].flatMap((s) => (s.state === 'running' && s.config.enabled ? s.tools : []))
  }

  /**
   * Starts these servers, if they're on and not running, and resolves once each has started or
   * failed, with the ones that failed and why. One still waiting to be tried again after a failed
   * start isn't tried, nor listed again: you were told when it failed.
   */
  async ensure(ids: string[]): Promise<McpFailure[]> {
    const configs = this.deps.configs().filter((c) => c.enabled && ids.includes(c.id))
    const asked = this.now()
    await Promise.all(configs.map((config) => this.start(config)))
    return configs.flatMap((config): McpFailure[] => {
      const server = this.servers.get(config.id)
      if (server?.state === 'sign-in') {
        return [{ id: config.id, name: config.name, error: 'It needs you to sign in.', signIn: true }]
      }
      return server?.state === 'error' && server.failedAt >= asked
        ? [{ id: config.id, name: config.name, error: server.error ?? 'It failed.' }]
        : []
    })
  }

  /**
   * Signs in to a web server in your browser (9.7), then connects to it again. Rejects with why it
   * didn't work; `signal` gives up waiting.
   */
  async signIn(serverId: string, signal?: AbortSignal): Promise<void> {
    const config = this.deps.configs().find((c) => c.id === serverId)
    const auth = config && this.authOf(config)
    if (!config || !auth) throw new Error('That server doesn’t sign in.')
    await auth.signIn(signal)
    await this.restart(serverId)
    const server = this.servers.get(serverId)
    if (server?.state !== 'running') throw new Error(server?.error ?? 'It still couldn’t connect.')
  }

  async signOut(serverId: string): Promise<void> {
    const config = this.deps.configs().find((c) => c.id === serverId)
    const auth = config && this.authOf(config)
    await auth?.signOut()
    await this.stop(serverId)
  }

  /** The servers that are on and that a chat would use (all of them but those it turned off). */
  enabledIds(): string[] {
    return this.deps
      .configs()
      .filter((c) => c.enabled)
      .map((c) => c.id)
  }

  /** Every server in Settings, with how it's doing and its tools. */
  info(): McpServerInfo[] {
    return this.deps.configs().map((config) => {
      const server = this.servers.get(config.id)
      const tools = server?.tools ?? []
      return {
        config,
        state: config.enabled ? (server?.state ?? 'stopped') : 'stopped',
        error: server?.error ?? null,
        serverName: server?.serverName ?? null,
        tools: (server?.definitions ?? []).map((d, i) => ({
          name: tools[i]?.name ?? d.name,
          title: d.title || d.name,
          description: d.description ?? '',
        })),
        tokens: estimateToolTokens(tools),
        transport: server?.transport ?? null,
        signedIn: config.type === 'http' && !!this.auths.get(config.id)?.auth.signedIn(),
      }
    })
  }

  /** Runs one of a server's tools, starting the server first if it isn't running. */
  async call(serverId: string, tool: string, args: unknown, signal: AbortSignal) {
    const config = this.deps.configs().find((c) => c.id === serverId)
    if (!config?.enabled) throw new Error('That MCP server is off or was removed.')
    await this.start(config)
    const server = this.servers.get(serverId)
    if (server?.state === 'sign-in') throw new McpError('It needs you to sign in.', NEEDS_SIGN_IN)
    if (!server?.client || server.state !== 'running') throw new Error(server?.error ?? 'The MCP server isn’t running.')
    try {
      return await server.client.callTool(tool, args, signal)
    } catch (error) {
      // The sign-in ran out and couldn't be renewed: the server waits for you to sign in again.
      if (error instanceof McpError && error.code === NEEDS_SIGN_IN) {
        server.state = 'sign-in'
        server.tools = []
        this.deps.onChange()
      }
      throw error
    }
  }

  /** Stops a server and starts it again, forgetting its crashes. */
  async restart(serverId: string): Promise<void> {
    await this.stop(serverId)
    const config = this.deps.configs().find((c) => c.id === serverId)
    if (config?.enabled) await this.start(config)
  }

  /**
   * Settings changed: stops servers that were removed, turned off or changed (a changed one starts
   * again with its new settings when it's next needed).
   */
  async sync(): Promise<void> {
    const configs = this.deps.configs()
    await Promise.all(
      [...this.servers.values()].map(async (server) => {
        const now = configs.find((c) => c.id === server.config.id)
        if (!now) {
          await this.stop(server.config.id)
          this.servers.delete(server.config.id)
        } else if (!now.enabled || JSON.stringify(now) !== JSON.stringify(server.config)) {
          await this.stop(server.config.id)
          server.config = now
        } else if (server.state === 'error') {
          // Something changed that the config doesn't show, like a key: one that failed tries again.
          server.retryAt = 0
        }
      }),
    )
    // A sign-in is for one address: a removed or moved server's goes.
    for (const [id, { url }] of this.auths) {
      if (configs.find((c) => c.id === id)?.url !== url) this.auths.delete(id)
    }
    this.deps.onChange()
  }

  async stopAll(): Promise<void> {
    await Promise.all([...this.servers.keys()].map((id) => this.stop(id)))
  }

  async stop(serverId: string): Promise<void> {
    const server = this.servers.get(serverId)
    if (!server) return
    server.stopping = true
    try {
      if (server.restartTimer) clearTimeout(server.restartTimer)
      server.restartTimer = null
      server.crashes = 0
      server.failedStarts = 0
      server.retryAt = 0
      if (server.starting) {
        // A start still going is cut short: quitting, or a change, shouldn't wait on a slow server.
        await server.opening?.close().catch(() => {})
        await server.starting.catch(() => {})
      }
      const client = server.client
      server.client = null
      server.tools = []
      server.definitions = []
      server.state = 'stopped'
      server.error = null
      if (client) await client.close()
    } finally {
      server.stopping = false
    }
    this.deps.onChange()
  }

  private start(config: McpServerConfig): Promise<void> {
    let server = this.servers.get(config.id)
    if (!server) {
      server = {
        config,
        state: 'stopped',
        error: null,
        serverName: null,
        client: null,
        definitions: [],
        tools: [],
        starting: null,
        opening: null,
        crashes: 0,
        startedAt: 0,
        restartTimer: null,
        failedStarts: 0,
        retryAt: 0,
        failedAt: 0,
        stopping: false,
        transport: null,
      }
      this.servers.set(config.id, server)
    }
    if (server.state === 'running') return Promise.resolve()
    if (server.starting) return server.starting
    // It failed to start a moment ago: it waits (Restart, or a change in Settings, tries at once).
    if (server.state === 'error' && server.retryAt > this.now()) return Promise.resolve()
    const running = server
    running.config = config
    running.starting = this.connect(running).finally(() => (running.starting = null))
    return running.starting
  }

  private async connect(server: Running): Promise<void> {
    const { config } = server
    if (server.restartTimer) clearTimeout(server.restartTimer)
    server.restartTimer = null
    server.state = 'starting'
    server.error = null
    this.deps.onChange()
    let client: McpClient | null = null
    try {
      const secrets = await this.deps.secrets(config.id)
      if (server.stopping) throw new Error('It was stopped.')
      const auth = this.authOf(config)
      const transport = (this.deps.transport ?? defaultTransport)(config, secrets, auth)
      client = new McpClient(transport, { name: 'pockagent', version: this.deps.version ?? '0' })
      const opened = client
      server.opening = opened
      opened.onClose((reason) => this.closed(server, opened, reason))
      const hello = await opened.connect()
      server.serverName = hello.serverInfo?.name ?? null
      server.client = opened
      await this.loadTools(server)
      // Its tools changed: listed again. One that can't list them now keeps the ones it had.
      opened.onToolsChanged(
        () =>
          void this.loadTools(server)
            .then(() => this.deps.onChange())
            .catch(() => {}),
      )
      server.state = 'running'
      server.startedAt = Date.now()
      server.failedStarts = 0
      server.retryAt = 0
      server.transport = (transport as Partial<HttpTransport>).kind?.() ?? (config.type === 'stdio' ? 'stdio' : null)
    } catch (error) {
      const signIn = error instanceof McpError && error.code === NEEDS_SIGN_IN
      server.state = signIn ? 'sign-in' : 'error'
      server.error = signIn ? null : (error as Error).message
      if (!signIn && !server.stopping) {
        server.failedAt = this.now()
        server.retryAt = server.failedAt + START_RETRY_MS[Math.min(server.failedStarts, START_RETRY_MS.length - 1)]!
        server.failedStarts++
      }
      // Its type, not the name you gave it, and the first line, not what it printed after (14.5).
      if (!signIn) log.warn(`An MCP server (${config.type}) didn’t start: ${errorSummary(error).split('\n')[0]}`)
      server.client = null
      // Its close isn't a crash: it was never running (closed() checks it's the running client).
      if (client) await client.close().catch(() => {})
    } finally {
      server.opening = null
    }
    this.deps.onChange()
  }

  private async loadTools(server: Running): Promise<void> {
    const client = server.client
    if (!client) return
    server.definitions = await client.listTools()
    server.tools = server.definitions.map((d) =>
      mcpTool(server.config, d, (name, args, signal) => this.call(server.config.id, name, args, signal)),
    )
  }

  /** The server went away: on purpose, or a crash, which starts it again after a while. */
  private closed(server: Running, client: McpClient, reason: string): void {
    if (server.stopping || server.client !== client) return
    server.client = null
    server.tools = []
    server.state = 'error'
    server.error = `It stopped. ${reason}`
    const which = `${server.config.type}${server.serverName ? `, ${server.serverName}` : ''}`
    log.warn(`An MCP server (${which}) stopped: ${reason.split('\n')[0]}`)
    if (Date.now() - server.startedAt > STEADY_MS) server.crashes = 0
    const delay = RESTART_DELAYS_MS[server.crashes]
    server.crashes++
    if (delay !== undefined) {
      server.restartTimer = setTimeout(() => {
        server.restartTimer = null
        const config = this.deps.configs().find((c) => c.id === server.config.id)
        if (config?.enabled) void this.start(config)
      }, delay)
      server.restartTimer.unref?.()
    }
    this.deps.onChange()
  }

  /** A web server's sign-in, made once per server and address. Null for a server on this Mac. */
  private authOf(config: McpServerConfig): OAuth | undefined {
    if (config.type !== 'http' || !config.url || !this.deps.auth) return undefined
    const known = this.auths.get(config.id)
    if (known?.url === config.url) return known.auth
    const auth = this.deps.auth(config)
    this.auths.set(config.id, { url: config.url, auth })
    return auth
  }
}

const defaultTransport = (config: McpServerConfig, secrets: ServerSecrets, auth?: HttpAuth): Transport =>
  config.type === 'http'
    ? httpTransport({ url: config.url!, headers: { ...config.headers, ...secrets.headers }, ...(auth && { auth }) })
    : stdioTransport({
        command: config.command,
        args: config.args,
        env: { ...config.env, ...secrets.env },
        cwd: config.cwd,
      })
