import type { ApiGroups } from '@shared/api'
import { isPluginServer, isReadOnlyServer } from '@shared/mcp'
import { LOCAL_ONLY } from '@shared/local-only'
import { resolveSettings, type Settings } from '@shared/settings'
import { removeServer, saveServer } from '@core/ai/mcp/config'
import type { AppContext } from '../app-context'

export const mcpApi = ({
  mcp,
  mcpSecrets,
  mcpSetup,
  claudeCode,
  plugins,
  settings,
  emit,
  dev,
}: AppContext): ApiGroups['mcp'] => {
  /** What Settings shows of a server read from Claude Code or a plugin: secret `${VAR}`s unfilled. */
  const shown = (id: string) =>
    claudeCode.shown(id) ??
    plugins
      .enabled()
      .flatMap((p) => p.servers)
      .find((s) => s.config.id === id)?.shown
  /** The servers that are on and may run (not in local-only mode, unless on your network). */
  const runnable = (): string[] => mcp.enabledIds().filter((id) => mcpSetup.reachable(id))
  /**
   * Saves the change in Settings, and stops servers that were removed, turned off or changed. Those
   * that are on start in the background, as Settings is open to show their tools, or why not.
   */
  const store = async (patch: Partial<Pick<Settings, 'mcpServers' | 'claudeCodeMcp'>>): Promise<void> => {
    emit({ type: 'settings-changed', settings: resolveSettings(settings.update(patch), dev) })
    await mcp.sync()
    void mcp.ensure(runnable())
  }
  /** Turns one of Claude Code's servers off (or on again) here; Claude Code's own files stay as they are. */
  const claudeCodeOff = (serverId: string, off: boolean): Partial<Settings> => {
    const now = settings.settings.claudeCodeMcp
    const rest = now.off.filter((id) => id !== serverId)
    return { claudeCodeMcp: { ...now, off: off ? [...rest, serverId] : rest } }
  }
  return {
    list: async (start) => {
      if (start) await mcp.ensure(runnable())
      return mcp.info().map((info) => {
        const from = mcpSetup.claudeCodeOf(info.config.id)
        const plugin = mcpSetup.pluginOf(info.config.id)
        const config = isReadOnlyServer(info.config.id) ? { ...info.config, ...shown(info.config.id) } : info.config
        return { ...info, config, ...(from && { claudeCode: from }), ...(plugin && { plugin }) }
      })
    },
    save: async (server) => store({ mcpServers: await saveServer(settings.settings.mcpServers, server, mcpSecrets) }),
    remove: async (serverId) => {
      if (isReadOnlyServer(serverId)) {
        throw new Error(
          isPluginServer(serverId)
            ? 'That one comes with a plugin: turn it off here, or remove the plugin.'
            : 'That one is Claude Code’s: turn it off here, or remove it in Claude Code.',
        )
      }
      await store({ mcpServers: await removeServer(settings.settings.mcpServers, serverId, mcpSecrets) })
    },
    setEnabled: async (serverId, enabled) =>
      store(
        isReadOnlyServer(serverId)
          ? claudeCodeOff(serverId, !enabled)
          : { mcpServers: settings.settings.mcpServers.map((c) => (c.id === serverId ? { ...c, enabled } : c)) },
      ),
    restart: async (serverId) => {
      if (!mcpSetup.reachable(serverId)) throw new Error(`${LOCAL_ONLY}, so only MCP servers on your network run.`)
      await mcp.restart(serverId)
      emit({ type: 'mcp-changed' })
    },
    signIn: async (serverId) => {
      if (!mcpSetup.reachable(serverId)) throw new Error(`${LOCAL_ONLY}, so only MCP servers on your network run.`)
      await mcp.signIn(serverId)
    },
    signOut: (serverId) => mcp.signOut(serverId),
    copyFromClaudeCode: async (serverId) => {
      const server = claudeCode.servers().find((s) => s.config.id === serverId)
      if (!server) throw new Error('That server isn’t in Claude Code’s setup any more.')
      const { config } = server
      const secrets = claudeCode.secrets(serverId)
      const mcpServers = await saveServer(
        settings.settings.mcpServers,
        {
          name: config.name,
          type: config.type,
          command: config.command,
          args: config.args,
          env: { ...config.env, ...secrets.env },
          cwd: config.cwd,
          url: config.url,
          headers: { ...config.headers, ...secrets.headers },
          enabled: true,
        },
        mcpSecrets,
      )
      // The copy takes over: Claude Code's goes off here, so its tools aren't there twice.
      await store({ mcpServers, ...claudeCodeOff(serverId, true) })
    },
    answerFolder: async (folder, allow) => {
      const now = settings.settings.claudeCodeMcp
      await store({ claudeCodeMcp: { ...now, folders: { ...now.folders, [folder]: allow ? 'allowed' : 'denied' } } })
    },
  }
}
