import { z } from 'zod'

/**
 * MCP servers (9.6): programs on your Mac that offer tools over the Model Context Protocol. You
 * add them in Settings → Tools; pockagent starts each one when a chat first needs it and talks to
 * it over its stdin and stdout (core/ai/mcp/). See docs/concepts/mcp.md.
 */

/** A server as Settings keeps it. Environment values that look secret are in the Keychain instead. */
export const mcpServerSchema = z.object({
  /** Short and fixed, from its first name: its tools are called `mcp__<id>__<tool>`. */
  id: z.string(),
  name: z.string(),
  /** The program, found on your login shell's PATH (`npx`, `uvx`, a full path). */
  command: z.string(),
  args: z.array(z.string()).default([]),
  /** Environment variables it starts with, apart from the secret ones. */
  env: z.record(z.string(), z.string()).default({}),
  /** The names of its environment variables whose values are in the Keychain. */
  secretEnv: z.array(z.string()).default([]),
  /** The folder it starts in; your home folder when null. */
  cwd: z.string().nullable().default(null),
  /** Off: it doesn't start, and no chat gets its tools. */
  enabled: z.boolean().default(true),
})

export type McpServerConfig = z.infer<typeof mcpServerSchema>

/** What a server is doing. */
export type McpServerState = 'stopped' | 'starting' | 'running' | 'error'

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
}

/** A server you're adding or changing: its settings, and its secret values to keep in the Keychain. */
export interface McpServerInput {
  /** The server being changed; missing for a new one. */
  id?: string
  name: string
  command: string
  args: string[]
  /** Every variable, secret or not. A secret one already saved can be sent as null to keep it. */
  env: Record<string, string | null>
  cwd: string | null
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
  let id = base
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`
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

/** One server read from JSON you paste, before it has an ID. */
export interface ParsedServer {
  name: string
  command: string
  args: string[]
  env: Record<string, string>
  cwd: string | null
}

/**
 * Servers from JSON in Claude Code's shape (`.mcp.json`, `~/.claude.json`, Claude Desktop's config):
 * `{ "mcpServers": { "github": { "command": "npx", "args": […], "env": {…} } } }`, or just the inner
 * object. Throws a sentence to show you when it can't read it, including for an HTTP server, which
 * comes later (9.7).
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
  if (!record(parsed)) throw new Error('Paste an object: { "mcpServers": { "name": { "command": … } } }.')
  const servers = record(parsed.mcpServers) ? parsed.mcpServers : parsed
  // A single server pasted on its own: { "command": "npx", … }.
  const entries: [string, unknown][] =
    typeof servers.command === 'string' ? [['server', servers]] : Object.entries(servers)
  if (entries.length === 0) throw new Error('There are no servers in it.')
  return entries.map(([name, value]) => {
    if (!record(value)) throw new Error(`“${name}” isn’t a server: it needs a "command".`)
    if (typeof value.url === 'string' || value.type === 'http' || value.type === 'sse') {
      throw new Error(
        `“${name}” is a server on the web. pockagent runs servers on this Mac for now; web ones come next.`,
      )
    }
    if (typeof value.command !== 'string' || !value.command.trim()) {
      throw new Error(`“${name}” has no "command" to run.`)
    }
    const args = Array.isArray(value.args) ? value.args.map(String) : []
    const env = record(value.env) ? Object.fromEntries(Object.entries(value.env).map(([k, v]) => [k, String(v)])) : {}
    return { name, command: value.command.trim(), args, env, cwd: typeof value.cwd === 'string' ? value.cwd : null }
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
