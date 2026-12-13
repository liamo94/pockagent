import { isLocalAddress } from '@shared/local-only'
import type { McpServerConfig, McpServerInfo } from '@shared/mcp'
import type { Settings } from '@shared/settings'
import type { ClaudeCodeServer, ClaudeCodeServers } from './claude-code'

/**
 * Which MCP servers there are and which a chat uses (9.6, 9.24): the ones you added in pockagent,
 * and Claude Code's, read from its files. Yours that are on go to every chat; Claude Code's user ones
 * too, and a folder's own only to chats linked to that folder, once its `.mcp.json` has your yes (or
 * Claude Code's). A chat can turn any of them off, and local-only mode keeps only web servers on
 * your own network.
 */
export class McpSetup {
  constructor(
    private readonly deps: {
      settings: () => Pick<Settings, 'mcpServers' | 'claudeCodeMcp' | 'localOnly'>
      claudeCode: ClaudeCodeServers
      /** The MCP servers of the plugins that are on (9.9), with each plugin's name. */
      pluginServers?: () => { config: McpServerConfig; plugin: string }[]
    },
  ) {}

  /** Every server, yours and Claude Code's, with Claude Code's on or off as you set it here. */
  configs(): McpServerConfig[] {
    const { mcpServers } = this.deps.settings()
    return [
      ...mcpServers,
      ...this.deps.claudeCode.servers().map((s) => ({ ...s.config, enabled: this.uses(s) })),
      ...this.plugins().map((s) => ({ ...s.config, enabled: !this.turnedOff(s.config.id) })),
    ]
  }

  /** The servers `chat` uses, by ID: on, for its folder, not turned off in it, and reachable. */
  usedBy(chat: { folder: string | null; mcpOff: string[] }): string[] {
    const { mcpServers } = this.deps.settings()
    const claudeCode = this.deps.claudeCode.forFolder(chat.folder).filter((s) => this.uses(s))
    // One name in more than one place: the folder's own wins, then its .mcp.json's, then the user
    // one, as in Claude Code.
    const rank = { local: 0, project: 1, user: 2 }
    const best = new Map<string, ClaudeCodeServer>()
    for (const s of claudeCode.toSorted((a, b) => rank[a.scope] - rank[b.scope])) {
      if (!best.has(s.config.name)) best.set(s.config.name, s)
    }
    const ids = [
      ...mcpServers.filter((c) => c.enabled).map((c) => c.id),
      ...claudeCode.filter((s) => best.get(s.config.name) === s).map((s) => s.config.id),
      // A plugin's go to every chat while it's on, as its skills do.
      ...this.plugins()
        .filter((s) => !this.turnedOff(s.config.id))
        .map((s) => s.config.id),
    ]
    return ids.filter((id) => !chat.mcpOff.includes(id) && this.reachable(id))
  }

  /** The chat's folder's `.mcp.json` servers that wait for a yes, from you or Claude Code, or null. */
  folderQuestion(chat: { folder: string | null }): { folder: string; servers: string[] } | null {
    if (!chat.folder) return null
    const { claudeCodeMcp } = this.deps.settings()
    if (claudeCodeMcp.folders[chat.folder]) return null
    const waiting = this.deps.claudeCode
      .forFolder(chat.folder)
      .filter((s) => s.scope === 'project' && !s.claudeCodeSays)
    return waiting.length > 0 ? { folder: chat.folder, servers: waiting.map((s) => s.config.name) } : null
  }

  /** Where one of Claude Code's servers comes from, for Settings; undefined for yours. */
  claudeCodeOf(id: string): McpServerInfo['claudeCode'] {
    const server = this.deps.claudeCode.servers().find((s) => s.config.id === id)
    if (!server) return undefined
    return {
      scope: server.scope,
      ...(server.folder && { folder: server.folder }),
      ...(server.scope === 'project' && !this.folderSaysYes(server) && { waiting: true as const }),
    }
  }

  /** The plugin a server comes from (9.9), for Settings; undefined for any other. */
  pluginOf(id: string): string | undefined {
    return this.plugins().find((s) => s.config.id === id)?.plugin
  }

  private plugins(): { config: McpServerConfig; plugin: string }[] {
    const all = this.deps.pluginServers?.() ?? []
    // A plugin both yours and Claude Code's has one server ID: yours (listed first) is used.
    return all.filter((s, i) => all.findIndex((t) => t.config.id === s.config.id) === i)
  }

  /** One of the servers read from elsewhere that you turned off here. */
  private turnedOff(id: string): boolean {
    return this.deps.settings().claudeCodeMcp.off.includes(id)
  }

  /** Whether a server may run in local-only mode: only a web server on your own network. */
  reachable(id: string): boolean {
    if (!this.deps.settings().localOnly) return true
    const config = this.configs().find((c) => c.id === id)
    return config?.type === 'http' && !!config.url && isLocalAddress(config.url)
  }

  /** Whether you use one of Claude Code's servers here: not turned off, and its folder said yes. */
  private uses(server: ClaudeCodeServer): boolean {
    if (this.turnedOff(server.config.id)) return false
    return server.scope !== 'project' || this.folderSaysYes(server)
  }

  private folderSaysYes(server: ClaudeCodeServer): boolean {
    if (server.claudeCodeSays) return server.claudeCodeSays === 'allowed'
    return this.deps.settings().claudeCodeMcp.folders[server.folder ?? ''] === 'allowed'
  }
}
