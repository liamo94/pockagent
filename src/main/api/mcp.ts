import type { ApiGroups } from '@shared/api'
import { resolveSettings } from '@shared/settings'
import { removeServer, saveServer } from '@core/ai/mcp/config'
import type { AppContext } from '../app-context'

export const mcpApi = ({ mcp, mcpSecrets, settings, emit, dev }: AppContext): ApiGroups['mcp'] => {
  /**
   * Saves the list in Settings, and stops servers that were removed, turned off or changed. Those
   * that are on start in the background, as Settings is open to show their tools, or why not.
   */
  const store = async (mcpServers: ReturnType<typeof settings.update>['mcpServers']): Promise<void> => {
    emit({ type: 'settings-changed', settings: resolveSettings(settings.update({ mcpServers }), dev) })
    await mcp.sync()
    void mcp.ensure(mcp.enabledIds())
  }
  return {
    list: async (start) => {
      if (start) await mcp.ensure(mcp.enabledIds())
      return mcp.info()
    },
    save: async (server) => store(await saveServer(settings.settings.mcpServers, server, mcpSecrets)),
    remove: async (serverId) => store(await removeServer(settings.settings.mcpServers, serverId, mcpSecrets)),
    setEnabled: async (serverId, enabled) =>
      store(settings.settings.mcpServers.map((c) => (c.id === serverId ? { ...c, enabled } : c))),
    restart: async (serverId) => {
      await mcp.restart(serverId)
      emit({ type: 'mcp-changed' })
    },
    signIn: (serverId) => mcp.signIn(serverId),
    signOut: (serverId) => mcp.signOut(serverId),
  }
}
