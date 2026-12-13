import type { ApiGroups } from '@shared/api'
import type { PluginInfo } from '@shared/plugins'
import { LOCAL_ONLY } from '@shared/local-only'
import { resolveSettings } from '@shared/settings'
import type { Plugin } from '@core/ai/plugins/library'
import type { AppContext } from '../app-context'

/** A plugin as the UI sees it: what it adds, without its servers' values. */
const info = (plugin: Plugin): PluginInfo => {
  const { skillsDir, servers, ...shown } = plugin
  void skillsDir
  void servers
  return shown
}

export const pluginsApi = ({ plugins, mcp, settings, chatWindow, emit, dev }: AppContext): ApiGroups['plugins'] => {
  /** A plugin's skills and servers come and go with it. */
  const changed = async (): Promise<void> => {
    emit({ type: 'plugins-changed' })
    emit({ type: 'skills-changed' })
    await mcp.sync()
  }
  /** git reaches the internet itself, past local-only mode's guard on fetch. */
  const online = (): void => {
    if (settings.settings.localOnly) throw new Error(`${LOCAL_ONLY}, so pockagent won’t run git to reach a repository.`)
  }
  return {
    list: async () => plugins.list().map(info),
    preview: async (gitUrl) => {
      if (gitUrl) {
        online()
        const { token, plugin } = await plugins.stageGit(gitUrl)
        return { token, plugin: info(plugin) }
      }
      const [dir] = await chatWindow.openDialog({
        properties: ['openDirectory'],
        buttonLabel: 'Look at plugin',
        message: 'Choose a plugin’s folder: the one with .claude-plugin/plugin.json.',
      })
      if (!dir) return null
      const { token, plugin } = plugins.stageFolder(dir)
      return { token, plugin: info(plugin) }
    },
    add: async (token) => {
      const name = await plugins.add(token)
      await changed()
      return name
    },
    cancel: (token) => plugins.cancel(token),
    update: async (pluginId) => {
      online()
      const said = await plugins.update(pluginId)
      await changed()
      return said
    },
    remove: async (pluginId) => {
      await plugins.remove(pluginId)
      await changed()
    },
    setEnabled: async (pluginId, enabled) => {
      const off = settings.settings.plugins.off.filter((id) => id !== pluginId)
      const next = settings.update({ plugins: { off: enabled ? off : [...off, pluginId] } })
      emit({ type: 'settings-changed', settings: resolveSettings(next, dev) })
      await changed()
    },
  }
}
