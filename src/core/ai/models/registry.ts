import type { LanguageModel } from 'ai'
import { pickDefaultModel } from '@shared/default-model'
import type { KeyProviderId, ModelInfo, ModelRef, ProviderId, ProviderInfo } from '@shared/types'
import type { AppState } from '../../settings/app-state'
import type { SettingsStore } from '../../settings/settings-store'
import { describeError } from '../errors'
import {
  claudeCodeModel,
  findClaude,
  listModels as listClaudeModels,
  readAccount,
  type ClaudeCodeConnection,
} from '../harness/claude-code/cli'
import type { ModelCatalogue } from './catalogue'
import { PROVIDERS } from './providers'
import type { SecretStore } from './secret-store'

/** Ties providers to your saved keys, your Claude Code connection and remembered model lists. */
export class ProviderRegistry {
  /** A problem found when re-checking Claude Code (e.g. signed out), shown in Settings. */
  private claudeCodeProblem: string | null = null

  constructor(
    private vault: SecretStore,
    private settings: SettingsStore,
    private state: AppState,
    private catalogue: ModelCatalogue,
    private onChange: () => void,
  ) {}

  list(): ProviderInfo[] {
    const keyed = Object.values(PROVIDERS).map((p): ProviderInfo => {
      const hint = this.vault.hint(p.id)
      return {
        kind: 'api-key',
        id: p.id,
        name: p.name,
        keyUrl: p.keyUrl,
        keyPlaceholder: p.keyPlaceholder,
        connected: !!hint,
        status: hint && `Key ending ${hint}`,
        models: hint ? this.state.models(p.id).map((m) => ({ ...m, ...this.catalogue.get(m) })) : [],
      }
    })
    const claude = this.claudeCode()
    const claudeCode: ProviderInfo = {
      kind: 'claude-code',
      id: 'claude-code',
      name: 'Claude Code',
      connected: !!claude,
      status: claude && (this.claudeCodeProblem ?? `Signed in · ${claude.account}`),
      models: claude ? this.state.models('claude-code') : [],
    }
    return [...keyed, claudeCode]
  }

  /** Models from every connected provider. */
  models(): ModelInfo[] {
    return this.list().flatMap((p) => p.models)
  }

  /** Your chosen default if it's still usable, otherwise a sensible pick. */
  defaultModel(): ModelRef | null {
    const chosen = this.settings.settings.defaultModel
    const models = this.models()
    if (chosen && models.some((m) => m.providerId === chosen.providerId && m.modelId === chosen.modelId)) {
      return chosen
    }
    return pickDefaultModel(models)
  }

  /** Tests the key by listing models, then saves both. Returns an error message or null. */
  async addKey(providerId: KeyProviderId, rawKey: string): Promise<string | null> {
    const key = rawKey.trim()
    if (!key) return 'Paste a key first.'
    let models: ModelInfo[]
    try {
      models = await PROVIDERS[providerId].listModels(key)
    } catch (error) {
      return describeError(error)
    }
    if (models.length === 0) return 'That key works, but it has no chat models available.'
    try {
      this.vault.set(providerId, key)
    } catch (error) {
      return describeError(error)
    }
    this.state.setModels(providerId, models)
    this.onChange()
    return null
  }

  /** Finds Claude Code, checks it's signed in to a Claude plan, and loads its models. */
  async connectClaudeCode(): Promise<string | null> {
    const path = await findClaude()
    if (!path) return 'Claude Code isn’t installed. Install it from claude.com/code, sign in, then try again.'
    try {
      const account = await readAccount(path)
      const models = await listClaudeModels(path)
      if (models.length === 0) return 'Claude Code didn’t list any models.'
      this.state.setModels('claude-code', models)
      this.state.setConnection('claude-code', { path, account })
    } catch (error) {
      return describeError(error)
    }
    this.claudeCodeProblem = null
    this.onChange()
    return null
  }

  disconnect(providerId: ProviderId): void {
    if (providerId === 'claude-code') this.state.setConnection('claude-code', null)
    else this.vault.remove(providerId)
    this.state.setModels(providerId, null)
    this.onChange()
  }

  /** Re-fetches model lists (and the price catalogue) in the background; failures keep the last known data. */
  async refreshModels(): Promise<void> {
    await Promise.all([
      this.catalogue.refresh(),
      this.refreshClaudeCode(),
      ...Object.values(PROVIDERS).map(async (p) => {
        const key = this.vault.get(p.id)
        if (!key) return
        try {
          this.state.setModels(p.id, await p.listModels(key))
        } catch {
          // Offline or a temporary error: the saved list is still fine.
        }
      }),
    ])
    this.onChange()
  }

  private async refreshClaudeCode(): Promise<void> {
    const connection = this.claudeCode()
    if (!connection) return
    try {
      const account = await readAccount(connection.path)
      if (account !== connection.account) this.state.setConnection('claude-code', { ...connection, account })
      this.state.setModels('claude-code', await listClaudeModels(connection.path))
      this.claudeCodeProblem = null
    } catch (error) {
      this.claudeCodeProblem = describeError(error)
    }
  }

  private claudeCode(): ClaudeCodeConnection | null {
    return this.state.connection<ClaudeCodeConnection>('claude-code')
  }

  languageModel(ref: ModelRef): LanguageModel {
    if (ref.providerId === 'claude-code') {
      const connection = this.claudeCode()
      if (!connection) throw new Error('Connect Claude Code in Settings to use this model.')
      return claudeCodeModel(connection, ref.modelId)
    }
    const provider = PROVIDERS[ref.providerId]
    const key = this.vault.get(ref.providerId)
    if (!key) throw new Error(`Add an ${provider.name} key in Settings to use this model.`)
    return provider.model(key, ref.modelId)
  }
}
