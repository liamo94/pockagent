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
    },
  ) {}

  /** Every server, yours and Claude Code's, with Claude Code's on or off as you set it here. */
  configs(): McpServerConfig[] {
    const { mcpServers } = this.deps.settings()
    return [...mcpServers, ...this.deps.claudeCode.servers().map((s) => ({ ...s.config, enabled: this.uses(s) }))]
  }

  /** The servers `chat` uses, by ID: on, for its folder, not turned off in it, and reachable. */
  usedBy(chat: { folder: string | null; mcpOff: string[] }): string[] {
    const { mcpServers } = this.deps.settings()
    const ids = [
      ...mcpServers.filter((c) => c.enabled).map((c) => c.id),
      ...this.deps.claudeCode
        .forFolder(chat.folder)
        .filter((s) => this.uses(s))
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

  /** Whether a server may run in local-only mode: only a web server on your own network. */
  reachable(id: string): boolean {
    if (!this.deps.settings().localOnly) return true
    const config = this.configs().find((c) => c.id === id)
    return config?.type === 'http' && !!config.url && isLocalAddress(config.url)
  }

  /** Whether you use one of Claude Code's servers here: not turned off, and its folder said yes. */
  private uses(server: ClaudeCodeServer): boolean {
    if (this.deps.settings().claudeCodeMcp.off.includes(server.config.id)) return false
    return server.scope !== 'project' || this.folderSaysYes(server)
  }

  private folderSaysYes(server: ClaudeCodeServer): boolean {
    if (server.claudeCodeSays) return server.claudeCodeSays === 'allowed'
    return this.deps.settings().claudeCodeMcp.folders[server.folder ?? ''] === 'allowed'
  }
}
