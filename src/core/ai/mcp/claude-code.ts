import { readFileSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import {
  isSecretEnv,
  isSecretHeader,
  parseServersJson,
  serverIdOf,
  type McpServerConfig,
  type ParsedServer,
} from '@shared/mcp'

/**
 * The MCP servers you set up for Claude Code (9.24), read so you don't add them twice. pockagent
 * only reads Claude Code's files, never writes them:
 *
 * - **user**: `mcpServers` in `~/.claude.json`, for every chat.
 * - **local**: `projects["/a/folder"].mcpServers` in `~/.claude.json` (Claude Code's `claude mcp add`
 *   without a scope), for chats linked to that folder.
 * - **project**: the folder's `.mcp.json`, shared in a repo, for chats linked to that folder. A
 *   cloned repo could add a server that runs anything, so Claude Code asks before using one, and so
 *   does pockagent, unless you said yes (or no) in Claude Code already.
 *
 * `${VAR}` and `${VAR:-default}` in them are filled in from the environment, as Claude Code does.
 * Their environment values and headers stay here, not in the configs the UI sees.
 * See docs/concepts/mcp.md.
 */

export type ClaudeCodeScope = 'user' | 'local' | 'project'

/** One of Claude Code's servers, as pockagent runs it. */
export interface ClaudeCodeServer {
  /** Its environment and headers are only names here; the values are in `secrets`. */
  config: McpServerConfig
  /** Its command, arguments and address as Settings shows them: secret `${VAR}`s left unfilled. */
  shown: ShownServer
  scope: ClaudeCodeScope
  /** The folder it's for (local and project scope). */
  folder?: string
  /** For a project's `.mcp.json`: what Claude Code says about it, if anything. */
  claudeCodeSays?: 'allowed' | 'denied'
}

/** What's read from one file, with when it was changed, to read again only when it is. */
interface Read<T> {
  mtimeMs: number
  value: T
}

export class ClaudeCodeServers {
  private home: Read<{ user: Parsed[]; local: Map<string, Parsed[]>; approvals: Map<string, Approval> }> | null = null
  private projects = new Map<string, Read<Parsed[]>>()
  private secretValues = new Map<string, { env: Record<string, string>; headers: Record<string, string> }>()

  constructor(
    private readonly deps: {
      /** Your home folder, where `~/.claude.json` is: read each time, as `os.homedir()` is. */
      home: () => string
      env?: Record<string, string | undefined>
    },
  ) {}

  private get configPath(): string {
    return join(this.deps.home(), '.claude.json')
  }

  /** Every server Claude Code has: its user ones, and every folder's it knows of or pockagent read. */
  servers(): ClaudeCodeServer[] {
    const home = this.readHome()
    const out: ClaudeCodeServer[] = home.user.map((p) => this.server(p, 'user'))
    for (const [folder, parsed] of home.local) out.push(...parsed.map((p) => this.server(p, 'local', folder)))
    for (const folder of this.projects.keys()) out.push(...this.projectServers(folder))
    // A folder's local and .mcp.json server of one name share an ID: the local one is used.
    return out.filter((server, i) => out.findIndex((s) => s.config.id === server.config.id) === i)
  }

  /** The servers for chats linked to `folder`: the user ones, and the folder's own. */
  forFolder(folder: string | null): ClaudeCodeServer[] {
    const home = this.readHome()
    const user = home.user.map((p) => this.server(p, 'user'))
    if (!folder) return user
    const local = (home.local.get(folder) ?? []).map((p) => this.server(p, 'local', folder))
    return [...user, ...local, ...this.projectServers(folder)]
  }

  /** What Settings shows of a server: its secret `${VAR}`s unfilled. */
  shown(serverId: string): ShownServer | undefined {
    return this.servers().find((s) => s.config.id === serverId)?.shown
  }

  /** A server's environment values and headers, to start it with. */
  secrets(serverId: string): { env: Record<string, string>; headers: Record<string, string> } {
    return this.secretValues.get(serverId) ?? { env: {}, headers: {} }
  }

  /** The files read so far, to watch for changes. */
  files(): string[] {
    return [this.configPath, ...[...this.projects.keys()].map((folder) => join(folder, '.mcp.json'))]
  }

  private projectServers(folder: string): ClaudeCodeServer[] {
    const path = join(folder, '.mcp.json')
    const read = readIfChanged(path, this.projects.get(folder), (text) => {
      const json = JSON.parse(text) as { mcpServers?: Record<string, unknown> }
      return safeParse(json.mcpServers ?? {})
    })
    this.projects.set(folder, read ?? { mtimeMs: 0, value: [] })
    const approval = this.readHome().approvals.get(folder)
    return (read?.value ?? []).map((p) => ({
      ...this.server(p, 'project', folder),
      ...(approval?.all || approval?.allowed.includes(p.name) ? { claudeCodeSays: 'allowed' as const } : {}),
      ...(approval?.denied.includes(p.name) ? { claudeCodeSays: 'denied' as const } : {}),
    }))
  }

  private readHome() {
    const read = readIfChanged(this.configPath, this.home ?? undefined, (text) => {
      const json = JSON.parse(text) as {
        mcpServers?: Record<string, unknown>
        projects?: Record<
          string,
          {
            mcpServers?: Record<string, unknown>
            enabledMcpjsonServers?: string[]
            disabledMcpjsonServers?: string[]
            enableAllProjectMcpServers?: boolean
          }
        >
      }
      const servers = (block: Record<string, unknown> | undefined): Parsed[] => safeParse(block ?? {})
      const local = new Map<string, Parsed[]>()
      const approvals = new Map<string, Approval>()
      for (const [folder, project] of Object.entries(json.projects ?? {})) {
        const parsed = servers(project.mcpServers)
        if (parsed.length > 0) local.set(folder, parsed)
        approvals.set(folder, {
          all: !!project.enableAllProjectMcpServers,
          allowed: project.enabledMcpjsonServers ?? [],
          denied: project.disabledMcpjsonServers ?? [],
        })
      }
      return { user: servers(json.mcpServers), local, approvals }
    })
    this.home = read ?? { mtimeMs: 0, value: { user: [], local: new Map(), approvals: new Map() } }
    return this.home.value
  }

  /** The server as pockagent runs it: an ID of its own, `${VAR}` filled in, values kept here. */
  private server(parsed: Parsed, scope: ClaudeCodeScope, folder?: string): ClaudeCodeServer {
    // Its own ID, apart from yours: `cc-github`, and for a folder's, the folder's mark too.
    const id = `cc-${serverIdOf(parsed.name, [])}${folder ? `-${createHash('sha1').update(folder).digest('hex').slice(0, 6)}` : ''}`
    // Claude Code starts a project's servers in the project.
    const { config, secrets, shown } = readOnlyServer(parsed, id, folder ?? null, this.deps.env ?? process.env)
    this.secretValues.set(id, secrets)
    return { scope, ...(folder && { folder }), config, shown }
  }
}

/** What Settings shows of a server read from elsewhere: what it runs, or its address. */
export type ShownServer = Pick<McpServerConfig, 'command' | 'args' | 'url'>

/**
 * A server read from someone else's config (Claude Code's, a plugin's, 9.9) as pockagent runs it:
 * `${VAR}` filled in from `env`, and its secret environment values and headers kept apart, shown
 * only by name, as with servers added in pockagent. `shown` is what Settings shows: a `${VAR}` in
 * its command, arguments or address whose value looks secret (`--token ${GITHUB_TOKEN}`) stays
 * as written there.
 */
export function readOnlyServer(
  parsed: ParsedServer,
  id: string,
  cwd: string | null,
  env: Record<string, string | undefined>,
): {
  config: McpServerConfig
  secrets: { env: Record<string, string>; headers: Record<string, string> }
  shown: ShownServer
} {
  const fill = (text: string): string => expand(text, env)
  // A path (`${CLAUDE_PLUGIN_ROOT}`, `${HOME}`) is shown filled in, however long: it isn't a key.
  const show = (text: string): string =>
    expand(text, env, (name, value) => !value.startsWith('/') && isSecretEnv(name, value))
  const fillAll = (values: Record<string, string>): Record<string, string> =>
    Object.fromEntries(Object.entries(values).map(([k, v]) => [k, fill(v)]))
  const envValues = fillAll(parsed.env)
  const headerValues = fillAll(parsed.headers)
  const plain = (values: Record<string, string>, secret: (k: string, v: string) => boolean) =>
    Object.fromEntries(Object.entries(values).filter(([k, v]) => !secret(k, v)))
  const secretNames = (values: Record<string, string>, secret: (k: string, v: string) => boolean) =>
    Object.entries(values).flatMap(([k, v]) => (secret(k, v) ? [k] : []))
  return {
    secrets: { env: envValues, headers: headerValues },
    shown: { command: show(parsed.command), args: parsed.args.map(show), url: parsed.url ? show(parsed.url) : null },
    config: {
      id,
      name: parsed.name,
      type: parsed.type,
      command: fill(parsed.command),
      args: parsed.args.map(fill),
      env: plain(envValues, isSecretEnv),
      secretEnv: secretNames(envValues, isSecretEnv),
      cwd: parsed.cwd ? fill(parsed.cwd) : cwd,
      url: parsed.url ? fill(parsed.url) : null,
      headers: plain(headerValues, isSecretHeader),
      secretHeaders: secretNames(headerValues, isSecretHeader),
      enabled: true,
    },
  }
}

type Parsed = ParsedServer
type Approval = { all: boolean; allowed: string[]; denied: string[] }

/** The servers in an `mcpServers` block, leaving out any it can't read rather than all of them. */
export function safeParse(block: Record<string, unknown>): Parsed[] {
  return Object.entries(block).flatMap(([name, value]) => {
    try {
      return parseServersJson(JSON.stringify({ mcpServers: { [name]: value } }))
    } catch {
      return []
    }
  })
}

/**
 * Reads `path` with `parse` if it changed since `known`, or gives `known` back; null when it's
 * missing or unreadable.
 */
function readIfChanged<T>(path: string, known: Read<T> | undefined, parse: (text: string) => T): Read<T> | null {
  let mtimeMs: number
  try {
    mtimeMs = statSync(path).mtimeMs
  } catch {
    return null
  }
  if (known && known.mtimeMs === mtimeMs) return known
  try {
    return { mtimeMs, value: parse(readFileSync(path, 'utf8')) }
  } catch {
    return known ?? null
  }
}

/**
 * `${VAR}` and `${VAR:-default}` filled in from `env`, as Claude Code does in its MCP config. One
 * whose value `keep` says is secret is left as written.
 */
export function expand(
  text: string,
  env: Record<string, string | undefined>,
  keep?: (name: string, value: string) => boolean,
): string {
  return text.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g, (written, name: string, fallback?: string) => {
    const value = env[name] !== undefined && env[name] !== '' ? env[name] : (fallback ?? '')
    return keep?.(name, value) ? written : value
  })
}
