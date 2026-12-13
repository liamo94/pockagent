import { z } from 'zod'

/**
 * MCP servers: programs that offer tools over the Model Context Protocol, on your Mac (9.6), where
 * pockagent starts each one and talks to it over its stdin and stdout, or on the web (9.7), where it
 * talks to it over HTTP, signing in with OAuth if it asks. You add them in Settings → MCP servers
 * (core/ai/mcp/). See docs/concepts/mcp.md.
 */

/** A server as Settings keeps it. Environment values that look secret are in the Keychain instead. */
export const mcpServerSchema = z.object({
  /** Short and fixed, from its first name: its tools are called `mcp__<id>__<tool>`. */
  id: z.string(),
  name: z.string(),
  /** On this Mac (`stdio`), or on the web (`http`, 9.7). */
  type: z.enum(['stdio', 'http']).default('stdio'),
  /** The program, found on your login shell's PATH (`npx`, `uvx`, a full path). Empty for a web server. */
  command: z.string().default(''),
  args: z.array(z.string()).default([]),
  /** Environment variables it starts with, apart from the secret ones. */
  env: z.record(z.string(), z.string()).default({}),
  /** The names of its environment variables whose values are in the Keychain. */
  secretEnv: z.array(z.string()).default([]),
  /** The folder it starts in; your home folder when null. */
  cwd: z.string().nullable().default(null),
  /** A web server's address (9.7). */
  url: z.string().nullable().default(null),
  /** Headers sent to a web server with every request, apart from the secret ones. */
  headers: z.record(z.string(), z.string()).default({}),
  /** The names of its headers whose values are in the Keychain (`Authorization`, `X-API-Key`). */
  secretHeaders: z.array(z.string()).default([]),
  /** Off: it doesn't start, and no chat gets its tools. */
  enabled: z.boolean().default(true),
})

export type McpServerConfig = z.infer<typeof mcpServerSchema>

/** What a server is doing. `sign-in`: a web server wants you to sign in before it answers (9.7). */
export type McpServerState = 'stopped' | 'starting' | 'running' | 'error' | 'sign-in'

/** How pockagent talks to it: stdin and stdout, the current HTTP transport, or the older one. */
export type McpTransportKind = 'stdio' | 'streamable-http' | 'sse'

/** A server as Settings shows it: what it's set to, how it's doing, and the tools it offers. */
export interface McpServerInfo {
  config: McpServerConfig
  state: McpServerState
  /** Why it couldn't start, or why it stopped, with the end of what it printed. */
  error: string | null
  /** What the server calls itself, once it's started. */
  serverName: string | null
  tools: { name: string; title: string; description: string }[]
  /** About how many tokens its tools' definitions add to every request that has them. */
  tokens: number
  /** How it was reached, once it has been. */
  transport: McpTransportKind | null
  /** Whether you're signed in to it with OAuth (9.7). */
  signedIn: boolean
  /**
   * Set up in Claude Code, which pockagent reads (9.24): user ones go to every chat, a folder's
   * (`local`, or its `.mcp.json`: `project`) to chats linked to that folder.
   */
  claudeCode?: { scope: 'user' | 'local' | 'project'; folder?: string; waiting?: true }
  /** A plugin's (9.9), by the plugin's name: read from it, on in every chat while the plugin is. */
  plugin?: string
}

/** Whether a server ID is one of Claude Code's, read rather than added here (9.24). */
export const isClaudeCodeServer = (id: string): boolean => id.startsWith('cc-')

/** Whether a server ID is a plugin's (9.9), read from the plugin. */
export const isPluginServer = (id: string): boolean => id.startsWith('pl-')

/** Whether a server is read from someone else's config (Claude Code's, a plugin's), not editable here. */
export const isReadOnlyServer = (id: string): boolean => isClaudeCodeServer(id) || isPluginServer(id)

/** A server you're adding or changing: its settings, and its secret values to keep in the Keychain. */
export interface McpServerInput {
  /** The server being changed; missing for a new one. */
  id?: string
  name: string
  type: 'stdio' | 'http'
  command: string
  args: string[]
  /** Every variable, secret or not. A secret one already saved can be sent as null to keep it. */
  env: Record<string, string | null>
  cwd: string | null
  url: string | null
  /** Every header, secret or not; a saved secret one can be sent as null to keep it. */
  headers: Record<string, string | null>
  enabled: boolean
}

/** The prefix of every MCP tool's name, so the model can tell them apart from pockagent's own. */
export const MCP_TOOL_PREFIX = 'mcp__'

/** A short ID made of `name`, unlike any in `taken`: "GitHub tools" → "github-tools". */
export function serverIdOf(name: string, taken: string[]): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24) || 'server'
  // `cc-` and `pl-` are how Claude Code's and plugins' servers are told apart (9.24, 9.9).
  let id = /^(cc|pl)-/.test(base) ? `my-${base}` : base
  const start = id
  for (let n = 2; taken.includes(id); n++) id = `${start}-${n}`
  return id
}

/**
 * What the model calls a server's tool: `mcp__github__create_issue`, as Claude Code names them.
 * Providers take letters, digits, `_` and `-`, at most 64 of them (OpenAI's limit).
 */
export function mcpToolName(serverId: string, tool: string): string {
  const name = `${MCP_TOOL_PREFIX}${serverId}__${tool}`.replace(/[^a-zA-Z0-9_-]/g, '_')
  if (name.length <= 64) return name
  // Long names keep their start and end, with a short hash of the whole so two don't meet.
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  const tag = hash.toString(36).slice(0, 6)
  return `${name.slice(0, 64 - tag.length - 1)}_${tag}`
}

/**
 * Whether an environment variable is a secret, to keep in the Keychain rather than in
 * settings.json: by its name (`GITHUB_TOKEN`, `API_KEY`), or a value that looks like a key.
 */
export function isSecretEnv(name: string, value: string): boolean {
  if (/KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH|PAT\b/i.test(name)) return true
  return /^(sk-|ghp_|gho_|github_pat_|xox[abp]-|AKIA|AIza)/.test(value) || /^[A-Za-z0-9_\-+/=]{32,}$/.test(value)
}

/**
 * Whether a header is a secret, to keep in the Keychain: `Authorization`, an API key, a token, a
 * cookie.
 */
export const isSecretHeader = (name: string, value: string): boolean =>
  /AUTHORIZATION|KEY|TOKEN|SECRET|COOKIE|PASSWORD/i.test(name) || isSecretEnv(name, value)

/** One server read from JSON you paste, before it has an ID. */
export interface ParsedServer {
  name: string
  type: 'stdio' | 'http'
  command: string
  args: string[]
  env: Record<string, string>
  cwd: string | null
  url: string | null
  headers: Record<string, string>
}

/**
 * Servers from JSON in Claude Code's shape (`.mcp.json`, `~/.claude.json`, Claude Desktop's config):
 * `{ "mcpServers": { "github": { "command": "npx", "args": […], "env": {…} } } }`, or just the inner
 * object; a web server has a `"url"` (and maybe `"headers"`) instead. Throws a sentence to show you
 * when it can't read it.
 */
export function parseServersJson(text: string): ParsedServer[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('That isn’t JSON. Paste an "mcpServers" block, as in Claude Code’s .mcp.json.')
  }
  const record = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === 'object' && !Array.isArray(value)
  const strings = (value: unknown): Record<string, string> =>
    record(value) ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, String(v)])) : {}
  if (!record(parsed)) throw new Error('Paste an object: { "mcpServers": { "name": { "command": … } } }.')
  const servers = record(parsed.mcpServers) ? parsed.mcpServers : parsed
  // A single server pasted on its own: { "command": "npx", … } or { "url": "https://…" }.
  const entries: [string, unknown][] =
    typeof servers.command === 'string' || typeof servers.url === 'string'
      ? [['server', servers]]
      : Object.entries(servers)
  if (entries.length === 0) throw new Error('There are no servers in it.')
  return entries.map(([name, value]) => {
    if (!record(value)) throw new Error(`“${name}” isn’t a server: it needs a "command" or a "url".`)
    if (typeof value.url === 'string') {
      if (!/^https?:\/\//i.test(value.url)) throw new Error(`“${name}” has a "url" that isn’t a web address.`)
      return {
        name,
        type: 'http' as const,
        command: '',
        args: [],
        env: {},
        cwd: null,
        url: value.url.trim(),
        headers: strings(value.headers),
      }
    }
    if (typeof value.command !== 'string' || !value.command.trim()) {
      throw new Error(`“${name}” has no "command" to run or "url" to reach.`)
    }
    return {
      name,
      type: 'stdio' as const,
      command: value.command.trim(),
      args: Array.isArray(value.args) ? value.args.map(String) : [],
      env: strings(value.env),
      cwd: typeof value.cwd === 'string' ? value.cwd : null,
      url: null,
      headers: {},
    }
  })
}

/**
 * Splits arguments typed on one line the way a shell would, keeping quoted ones whole:
 * `-y "@modelcontextprotocol/server-filesystem" "~/My Notes"`.
 */
export function splitArgs(line: string): string[] {
  const args: string[] = []
  const pattern = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g
  for (const match of line.matchAll(pattern)) args.push(match[1]?.replace(/\\(.)/g, '$1') ?? match[2] ?? match[3]!)
  return args
}

/** Arguments back on one line, quoting the ones with spaces, for the form. */
export const joinArgs = (args: string[]): string =>
  args.map((arg) => (/[\s"']/.test(arg) || arg === '' ? `"${arg.replace(/(["\\])/g, '\\$1')}"` : arg)).join(' ')
