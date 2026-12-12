import { isExtraKey, providerKind } from '@shared/accounts'
import type { ProviderInfo, Settings } from '@shared/types'

export interface DiagnosticsInfo {
  appVersion: string
  packaged: boolean
  /** e.g. { electron: '39.0.0', chrome: '…', node: '…' } */
  versions: Record<string, string | undefined>
  os: string
  arch: string
  dataDir: string
  homeDir: string
  providers: ProviderInfo[]
  settings: Settings
  chatCount: number
}

/**
 * What "Copy diagnostics" puts on the clipboard, to paste into a bug report. It says which
 * providers are connected and how the app is set up, but nothing private: no keys, accounts,
 * system prompt or chat content, and the data folder with your home folder as ~. A key's name
 * (8.16a) is something you wrote, so an extra key is only "another key".
 */
/** A provider without the name you gave its key: "Anthropic, another key", "Claude Code, another login" (8.16b). */
const unnamed = (p: ProviderInfo): string =>
  p.auth === 'local' ? p.name : isExtraKey(p.id) ? `${p.kindName}, ${another(p.auth)}` : p.kindName

const another = (auth: ProviderInfo['auth']): string => (auth === 'cli' ? 'another login' : 'another key')

export function formatDiagnostics(info: DiagnosticsInfo): string {
  const { settings } = info
  const model = settings.defaultModel
  const inHome = info.dataDir === info.homeDir || info.dataDir.startsWith(`${info.homeDir}/`)
  const dataDir = inHome ? `~${info.dataDir.slice(info.homeDir.length)}` : info.dataDir
  const shortcuts = (keys: Record<string, string>): string =>
    Object.entries(keys)
      .filter(([, accelerator]) => accelerator)
      .map(([id, accelerator]) => `${id}=${accelerator}`)
      .join(', ') || 'none'
  return [
    `pockagent ${info.appVersion}${info.packaged ? '' : ' (development)'}`,
    `${info.os} (${info.arch})`,
    ['electron', 'chrome', 'node'].map((name) => `${name} ${info.versions[name] ?? '?'}`).join(', '),
    `Data folder: ${dataDir}`,
    `Chats: ${info.chatCount}`,
    'Providers:',
    ...info.providers.map(
      (p) => `  ${unnamed(p)}: ${p.connected ? `connected, ${p.models.length} models` : 'not connected'}`,
    ),
    `Default model: ${model ? `${providerKind(model.providerId)}/${model.modelId}${isExtraKey(model.providerId) ? `, ${another(info.providers.find((p) => p.id === providerKind(model.providerId))?.auth ?? 'api-key')}` : ''}` : 'none'}`,
    `Appearance: ${settings.appearance}, theme ${settings.theme}`,
    `Notifications: ${settings.notifications ? 'on' : 'off'}, launch at login: ${settings.launchAtLogin ? 'on' : 'off'}`,
    `System prompt: ${settings.systemPrompt ? 'set' : 'none'}`,
    `Global shortcuts: ${shortcuts(settings.shortcuts)}`,
    `Window shortcuts: ${shortcuts(settings.windowShortcuts)}`,
  ].join('\n')
}
