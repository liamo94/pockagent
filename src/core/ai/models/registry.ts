import type { LanguageModelV4, TranscriptionModelV4 } from '@ai-sdk/provider'
import { wrapLanguageModel } from 'ai'
import { extraKeys, isExtraKey, keyLabel, keyNameProblem, newKeyId, providerKind, withoutField } from '@shared/accounts'
import { pickDefaultModel } from '@shared/default-model'
import type { SpendingLimit } from '@shared/spending'
import { withArticle } from '@shared/format'
import { isLocalAddress, LOCAL_ONLY } from '@shared/local-only'
import { sameModel } from '@shared/model-ref'
import type { ModelInfo, ModelPrice, ModelRef, ProviderId, ProviderInfo, RequestLabel } from '@shared/types'
import type { AppState } from '../../settings/app-state'
import type { SettingsStore } from '../../settings/settings-store'
import { countTokens } from '../count-tokens'
import type { ModelContext } from '../context/build-context'
import type { TranscriptionChoice } from '../transcription'
import { classifyError, describeError, keyCantUse, KnownError } from '../errors'
import { CacheDiagnoser } from '../cache-diagnosis'
import { repeats, withCacheBreakpoints, withSession } from '../prompt-caching'
import { withThinkingShown } from '../show-thinking'
import type { RequestRecorder } from '../recorder'
import { meterUsage, type LogUsage } from '../usage-meter'
import type { ModelCatalogue } from './catalogue'
import type { ApiKeyProvider, CliProvider, LocalConnection, LocalProvider, ProviderDefinition } from './definition'
import type { SecretStore } from './secret-store'

/**
 * Ties provider definitions to how you've connected them: API keys in the SecretStore,
 * CLI connections and remembered model lists in AppState, prices from the catalogue. A second key
 * for a provider is a provider of its own (8.16a, shared/accounts.ts), so from here on nothing
 * needs to know whether a provider is a key or a kind.
 */
export class ProviderRegistry {
  /** Problems found when re-checking a CLI provider (e.g. signed out), shown in Settings. */
  private problems = new Map<ProviderId, string>()
  /** The refresh in progress, so two callers share one. */
  private refreshing: Promise<void> | null = null
  private refreshedAt = -Infinity

  constructor(
    private definitions: ProviderDefinition[],
    private secrets: SecretStore,
    private settings: SettingsStore,
    private state: AppState,
    private catalogue: ModelCatalogue,
    private recorder: RequestRecorder,
    private onChange: () => void,
    /** Where every call's usage goes (core/ai/usage-meter.ts). */
    private logUsage: LogUsage = () => {},
    private now: () => number = Date.now,
  ) {}

  /**
   * Whether the provider may run now. In local-only mode (7.6) only one that runs models on this Mac
   * or your network may: Ollama and LM Studio at a local address, and Apple Intelligence.
   */
  private allowed(d: ProviderDefinition): boolean {
    if (!this.settings.settings.localOnly) return true
    if (d.billing !== 'local') return false
    return d.auth !== 'local' || isLocalAddress(this.local(d)?.url ?? d.defaultUrl)
  }

  /** What local-only mode says when you try to `doing` a provider it stops: "connect", "add a key for". */
  private refused(d: ProviderDefinition, doing: string): string {
    return `${LOCAL_ONLY}, and ${d.name} isn’t on this Mac. Turn it off in Settings → Privacy to ${doing} it.`
  }

  /**
   * Every provider: the definitions, each one with an API key followed by your extra keys for it
   * (8.16a), as copies with their own ID and name: "Anthropic · Work". A first key you've named is
   * "Anthropic · Personal".
   */
  private get all(): ProviderDefinition[] {
    const accounts = this.settings.settings.accounts
    return this.definitions.flatMap((d): ProviderDefinition[] => {
      if (d.auth !== 'api-key') return [d]
      const key = (id: ProviderId): ApiKeyProvider => ({ ...d, id, name: keyLabel(d.name, accounts[id]?.name) })
      return [key(d.id), ...extraKeys(accounts, d.id).map(key)]
    })
  }

  /** Every provider, with the models the pickers list: in local-only mode, only local ones'. */
  list(): Promise<ProviderInfo[]> {
    return Promise.all(
      this.all.map(async (d): Promise<ProviderInfo> => {
        const base = { id: d.id, name: d.name, billing: d.billing }
        if (d.auth === 'api-key') {
          const hint = await this.secrets.hint(d.id)
          const keyName = this.settings.settings.accounts[d.id]?.name
          return {
            ...base,
            auth: 'api-key',
            kindName: this.kindOf(d).name,
            ...(keyName ? { keyName } : {}),
            keyUrl: d.keyUrl,
            keyPlaceholder: d.keyPlaceholder,
            ...(d.keyNote ? { keyNote: d.keyNote } : {}),
            ...(d.shortList ? { choosesModels: true } : {}),
            connected: !!hint,
            status: hint && `Key ending ${hint}`,
            models: hint && this.allowed(d) ? this.shown(d, this.keyedModels(d)) : [],
          }
        }
        if (d.auth === 'local') {
          const connection = this.local(d)
          return {
            ...base,
            auth: 'local',
            about: d.about,
            address: connection?.url ?? d.defaultUrl,
            defaultAddress: d.defaultUrl,
            connected: !!connection,
            status: connection ? (this.problems.get(d.id) ?? `Running at ${connection.url}`) : null,
            models: connection && this.allowed(d) ? this.state.models(d.id) : [],
          }
        }
        const connection = this.state.connection(d.id)
        return {
          ...base,
          auth: 'cli',
          about: d.about,
          connected: !!connection,
          status: connection ? (this.problems.get(d.id) ?? d.describe(connection)) : null,
          models:
            connection && this.allowed(d) ? this.state.models(d.id).map((m) => withPdf(d, this.fromCatalogue(m))) : [],
        }
      }),
    )
  }

  /**
   * Models from every connected provider, including the ones a provider with a short list doesn't
   * show in the pickers, so a chat on one still finds its limits and price.
   */
  async models(): Promise<ModelInfo[]> {
    const listed = await this.list()
    return listed.flatMap((p) => {
      const d = this.find(p.id)
      return p.connected && d.auth === 'api-key' && d.shortList && this.allowed(d) ? this.keyedModels(d) : p.models
    })
  }

  /** Every model a provider has, for Settings to choose from when it only lists some (OpenRouter). */
  async allModels(providerId: ProviderId): Promise<ModelInfo[]> {
    const d = this.find(providerId)
    if (d.auth !== 'api-key' || !(await this.secrets.hint(d.id))) return []
    return this.keyedModels(d)
  }

  /** Sets the models the pickers list for a provider with a short list; null goes back to it. */
  showModels(providerId: ProviderId, modelIds: string[] | null): void {
    const shownModels = { ...this.settings.settings.shownModels }
    if (modelIds) shownModels[providerId] = modelIds
    else delete shownModels[providerId]
    this.settings.update({ shownModels })
    this.onChange()
  }

  /**
   * The models the pickers list, from every connected provider: what titles, summaries and image
   * descriptions choose from, so they only go to a model you can see. models() has OpenRouter's
   * hundreds, and 7.8 found a title going to one from a maker you'd never picked.
   */
  async listedModels(): Promise<ModelInfo[]> {
    return (await this.list()).flatMap((p) => p.models)
  }

  /** Your chosen default if it's still usable, otherwise a sensible pick from the models the pickers show. */
  async defaultModel(): Promise<ModelRef | null> {
    const chosen = this.settings.settings.defaultModel
    if ((await this.models()).some((m) => sameModel(m, chosen))) return chosen
    return pickDefaultModel((await this.list()).flatMap((p) => p.models))
  }

  /**
   * Tests the key by listing models, then saves both. Returns an error message or null. With a
   * `name`, a provider that has a key already takes this one as another key (8.16a), a provider of
   * its own; without, it replaces the first key. The first key can have a name too.
   */
  async addKey(providerId: ProviderId, rawKey: string, name = ''): Promise<string | null> {
    const provider = this.find(providerKind(providerId))
    if (provider.auth !== 'api-key') return `${provider.name} doesn’t use an API key.`
    const key = rawKey.trim()
    if (!key) return 'Paste a key first.'
    if (!this.allowed(provider)) return this.refused(provider, 'add a key for')
    const accounts = this.settings.settings.accounts
    const named = name.trim()
    const another = !!named && !!(await this.secrets.hint(provider.id))
    if (named) {
      const problem = keyNameProblem(named, provider.id, accounts, another ? undefined : provider.id)
      if (problem) return problem
    }
    const same = another ? await this.savedAs(provider, key) : null
    if (same) return `That key is saved already, as ${same}.`
    const id = another ? newKeyId(provider.id, named, accounts) : provider.id
    try {
      const models = await provider.listModels(key)
      if (models.length === 0) return 'That key works, but it has no chat models available.'
      await this.secrets.set(id, key)
      this.state.setModels(id, ownModels(id, models))
      // A new key may use what the last one couldn't.
      this.state.setRefusedModels(id, null)
    } catch (error) {
      return describeError(error)
    }
    if (named) {
      // A removed key with this name comes back with its limit; it's no longer removed.
      const kept = withoutField(accounts[id], 'removed')
      const shownModels = this.settings.settings.shownModels
      const chosen = shownModels[provider.id]
      this.settings.update({
        accounts: { ...accounts, [id]: { ...kept, name: named } },
        // A second OpenRouter key starts with the models you chose for the first.
        ...(chosen && !shownModels[id] ? { shownModels: { ...shownModels, [id]: chosen } } : {}),
      })
    }
    this.onChange()
    return null
  }

  /** Which of the provider's keys is `key`, by name, or null when it's new. */
  private async savedAs(provider: ApiKeyProvider, key: string): Promise<string | null> {
    for (const d of this.all) {
      if (d.auth === 'api-key' && providerKind(d.id) === provider.id && (await this.secrets.get(d.id)) === key)
        return d.name
    }
    return null
  }

  /**
   * Names a key (8.16a): "Work". An extra key has to have a name; the first key's can be cleared,
   * and it's then just "Anthropic". Returns a problem to show, or null.
   */
  renameKey(providerId: ProviderId, name: string): string | null {
    const provider = this.all.find((d) => d.id === providerId)
    if (provider?.auth !== 'api-key') return 'There’s no key to rename.'
    const accounts = this.settings.settings.accounts
    const named = name.trim()
    if (named || isExtraKey(providerId)) {
      const problem = keyNameProblem(named, providerKind(providerId), accounts, providerId)
      if (problem) return problem
    }
    const kept = withoutField(accounts[providerId], 'name')
    this.settings.update({ accounts: { ...accounts, [providerId]: named ? { ...kept, name: named } : kept } })
    this.onChange()
    return null
  }

  /** Sets a key's own spending limit (8.16a, core/ai/spending-limit.ts); null for none. */
  setKeyLimit(providerId: ProviderId, limit: SpendingLimit | null): void {
    const accounts = this.settings.settings.accounts
    const kept = withoutField(accounts[providerId], 'limit')
    this.settings.update({ accounts: { ...accounts, [providerId]: limit ? { ...kept, limit } : kept } })
  }

  /** A provider's name: "Anthropic · Work". */
  name(providerId: ProviderId): string {
    return this.find(providerId).name
  }

  /**
   * Connects a CLI provider (finds it, checks you're signed in, loads its models), or a local app
   * at `address`, else where it was last found, else its usual address.
   */
  async connect(providerId: ProviderId, address?: string): Promise<string | null> {
    const provider = this.find(providerId)
    if (provider.auth === 'local') return this.connectLocal(provider, address)
    if (provider.auth !== 'cli') return `${provider.name} uses an API key.`
    if (!this.allowed(provider)) return this.refused(provider, 'connect')
    try {
      const connection = await provider.connect()
      const models = await provider.listModels(connection)
      if (models.length === 0) return `${provider.name} didn’t list any models.`
      this.state.setModels(providerId, models)
      this.state.setConnection(providerId, connection)
    } catch (error) {
      return describeError(error)
    }
    this.problems.delete(providerId)
    this.onChange()
    return null
  }

  private async connectLocal(provider: LocalProvider, address?: string): Promise<string | null> {
    const url = (address?.trim() || this.local(provider)?.url || provider.defaultUrl).replace(/\/+$/, '')
    if (!/^https?:\/\/[^/]+/.test(url)) return 'That isn’t an address, like http://localhost:11434.'
    if (this.settings.settings.localOnly && !isLocalAddress(url)) {
      return `${LOCAL_ONLY}, and ${url} isn’t on this Mac or your network.`
    }
    try {
      const models = await provider.listModels(url)
      if (models.length === 0) return `${provider.name} has no chat models yet. Download one in it first.`
      this.state.setModels(provider.id, models)
      this.state.setConnection(provider.id, { url } satisfies LocalConnection)
    } catch (error) {
      return describeError(error)
    }
    this.problems.delete(provider.id)
    this.onChange()
    return null
  }

  /**
   * Opens a local app that isn't running (`open` runs its start command, or opens it by name), then
   * waits up to `wait` ms for it to answer, so its models and status are fresh. Resolves to a
   * problem to show, or null.
   */
  async start(
    providerId: ProviderId,
    open: (appName: string, command?: string[]) => Promise<void>,
    wait = 10_000,
    pause = (ms: number) => new Promise((done) => setTimeout(done, ms)),
  ): Promise<string | null> {
    const provider = this.find(providerId)
    if (provider.auth !== 'local') return `${provider.name} isn’t an app on this Mac.`
    try {
      await open(provider.appName, provider.startCommand)
    } catch {
      return `Couldn’t open ${provider.appName}. Is it installed?`
    }
    for (let waited = 0; waited < wait; waited += 1000) {
      await pause(1000)
      if (await this.refreshLocal(provider)) {
        this.onChange()
        return null
      }
    }
    this.onChange()
    return `${provider.appName} opened, but isn’t answering yet. ${provider.startHint}`
  }

  /** Unloads what local apps loaded for pockagent (LM Studio's models), for quitting. Never throws. */
  async release(): Promise<void> {
    await Promise.all(this.definitions.map((d) => (d.auth === 'local' ? d.release?.() : undefined)))
  }

  /**
   * Removes a key, or disconnects an app. An extra key's name is kept, marked removed (8.16a), so
   * its chats and usage still say whose it was; adding a key with that name brings it back.
   */
  async disconnect(providerId: ProviderId): Promise<void> {
    if (this.find(providerId).auth === 'api-key') {
      await this.secrets.remove(providerId)
      const accounts = this.settings.settings.accounts
      if (isExtraKey(providerId)) {
        this.settings.update({ accounts: { ...accounts, [providerId]: { ...accounts[providerId], removed: true } } })
      }
    } else this.state.setConnection(providerId, null)
    this.state.setModels(providerId, null)
    this.state.setRefusedModels(providerId, null)
    this.onChange()
  }

  /** Re-fetches model lists (and the price catalogue) in the background; failures keep the last known data. */
  refreshModels(): Promise<void> {
    // In local-only mode, models.dev's prices and the providers on the internet wait.
    const online = !this.settings.settings.localOnly
    this.refreshing ??= Promise.all([
      ...(online ? [this.catalogue.refresh()] : []),
      ...this.all.filter((d) => this.allowed(d)).map((d) => this.refresh(d)),
    ])
      .then(() => this.onChange())
      .finally(() => {
        this.refreshing = null
        this.refreshedAt = this.now()
      })
    return this.refreshing
  }

  /**
   * Refreshes when the last refresh is older than `maxAge`. The app can stay open for weeks, so
   * refreshing only at launch would miss new models and a Claude Code sign-out.
   */
  async refreshIfStale(maxAge: number): Promise<void> {
    if (this.now() - this.refreshedAt >= maxAge) await this.refreshModels()
  }

  /** Whether the provider can hold a model to a JSON Schema, or it has to be asked in words. */
  holdsToSchema(providerId: ProviderId): boolean {
    return this.find(providerId).holdsToSchema !== false
  }

  billingUrl(providerId: ProviderId): string | null {
    return this.lookup(providerId)?.billingUrl ?? null
  }

  /**
   * The model to call, its usage logged and recorded (when that's on) under `label`, which says
   * what the call is for. A per-token model's price goes with both, so its cost can be shown. For a
   * model that needs them, cache breakpoints, a router's session and the ask for its thinking are
   * added outside the recorder, so the record shows them.
   */
  async languageModel(ref: ModelRef, label: RequestLabel): Promise<LanguageModelV4> {
    const provider = this.find(ref.providerId)
    if (!this.allowed(provider)) {
      throw new KnownError('model-unavailable', `${LOCAL_ONLY}. Switch this chat to a model on this Mac to send.`)
    }
    const price = provider.billing === 'plan' ? undefined : this.priceOf(provider, ref)
    // While recording, ask why each reply missed the cache, for the inspector.
    const diagnoser =
      this.recorder.on && provider.cacheDiagnostics && repeats(label)
        ? new CacheDiagnoser(this.recorder.lastMessageId(label.chatId, ref))
        : undefined
    const metered = meterUsage(
      await this.signedIn(provider, ref, diagnoser?.fetch),
      { ref, label, price },
      this.logUsage,
    )
    const recorded = this.recorder.wrap(metered, { ref, label, price, ...(diagnoser ? { diagnoser } : {}) })
    // A chat reply asks for the thinking, where the model thinks (7.18).
    const ask = provider.showThinking
    const shown =
      ask && this.thinks(provider, ref)
        ? withThinkingShown(recorded, label, (params) => ask(params, ref.modelId))
        : recorded
    const routed = provider.sameHost ? withSession(shown, label, provider.sameHost(label.chatId)) : shown
    const marks = provider.cacheBreakpoints
    return (typeof marks === 'function' ? marks(ref.modelId) : marks)
      ? withCacheBreakpoints(routed, label, this.settings.settings.cacheTtl)
      : routed
  }

  /**
   * The first connected provider's transcription model (core/ai/transcription.ts), or null when no
   * connected provider has one. Today that's OpenAI, and Mock in development. `fetch` sends its
   * requests, when given. `prefer` goes first: the chat's provider, so a chat on your work OpenAI
   * key transcribes with it (8.16a).
   */
  async transcriptionModel(fetch?: typeof globalThis.fetch, prefer?: ProviderId): Promise<TranscriptionChoice | null> {
    const all = this.all
    for (const provider of [...all.filter((d) => d.id === prefer), ...all.filter((d) => d.id !== prefer)]) {
      if (provider.auth === 'local' || !this.allowed(provider)) continue
      let model: TranscriptionModelV4 | null = null
      if (provider.auth === 'api-key' && provider.transcription) {
        const key = await this.secrets.get(provider.id)
        if (key) model = provider.transcription.model(key, fetch)
      } else if (provider.auth === 'cli' && provider.transcription) {
        const connection = this.state.connection(provider.id)
        if (connection) model = provider.transcription.model(connection, fetch)
      }
      if (!model || !provider.transcription) continue
      const { modelId, price, maxBytes } = provider.transcription
      return {
        model,
        ref: { providerId: provider.id, modelId },
        ...(price ? { price } : {}),
        ...(maxBytes ? { maxBytes } : {}),
      }
    }
    return null
  }

  /**
   * What a provider can say about a chat's size. `chatSize`: a reply's input count is the chat's
   * size, so the bar can start from it; not for a harness, which adds its own prompt, or a local app. `exact`: it
   * can count a request's tokens before it's sent.
   */
  counting(providerId: ProviderId): { chatSize: boolean; exact: boolean } {
    const provider = this.find(providerId)
    // A local app's count can leave out the start of the chat it kept from last time (Ollama's
    // prompt_eval_count does), so its chats are estimated, like a harness's.
    return { chatSize: provider.auth === 'api-key', exact: provider.auth === 'api-key' && !!provider.tokenCounter }
  }

  /** How many tokens `context` is for the model, counted by its provider. Null when the provider can't count. */
  async countTokens(ref: ModelRef, context: ModelContext): Promise<number | null> {
    const provider = this.find(ref.providerId)
    if (provider.auth !== 'api-key' || !provider.tokenCounter || !this.allowed(provider)) return null
    const key = await this.secrets.get(provider.id)
    if (!key) throw this.noKey(provider)
    return countTokens((fetch) => provider.languageModel(key, ref.modelId, fetch), provider.tokenCounter, context)
  }

  /** The provider's model, signed in with your key or connection. */
  private async signedIn(
    provider: ProviderDefinition,
    ref: ModelRef,
    fetch?: typeof globalThis.fetch,
  ): Promise<LanguageModelV4> {
    if (provider.auth === 'api-key') {
      const key = await this.secrets.get(provider.id)
      if (!key) throw this.noKey(provider)
      return this.hidesWhenRefused(provider.languageModel(key, ref.modelId, fetch), ref)
    }
    if (provider.auth === 'local') {
      const connection = this.local(provider)
      if (!connection) throw new Error(`Connect ${provider.name} in Settings to use this model.`)
      const info = this.state.models(provider.id).find((m) => sameModel(m, ref))
      return provider.languageModel(connection.url, ref.modelId, info)
    }
    const connection = this.state.connection(provider.id)
    if (!connection) throw new Error(`Connect ${provider.name} in Settings to use this model.`)
    return provider.languageModel(connection, ref.modelId)
  }

  /**
   * The model, hidden from then on if the provider says your key can't use it (keyCantUse): Gemini
   * lists models it no longer gives new users, and ones its free tier doesn't include.
   */
  private hidesWhenRefused(model: LanguageModelV4, ref: ModelRef): LanguageModelV4 {
    const notice = (error: unknown): never => {
      if (keyCantUse(error) && !this.state.refusedModels(ref.providerId).includes(ref.modelId)) {
        this.state.setRefusedModels(ref.providerId, [...this.state.refusedModels(ref.providerId), ref.modelId])
        this.onChange()
      }
      throw error
    }
    return wrapLanguageModel({
      model,
      middleware: {
        specificationVersion: 'v4',
        wrapGenerate: async ({ doGenerate }) => {
          try {
            return await doGenerate()
          } catch (error) {
            return notice(error)
          }
        },
        wrapStream: async ({ doStream }) => {
          try {
            return await doStream()
          } catch (error) {
            return notice(error)
          }
        },
      },
    })
  }

  /**
   * Why a keyed provider's model can't be used: it has no key. An extra key you removed (8.16a)
   * offers Switch model (`model-unavailable`), with the same model on another key first.
   */
  private noKey(provider: ApiKeyProvider): Error {
    return isExtraKey(provider.id)
      ? new KnownError(
          'model-unavailable',
          `The ${provider.name} key was removed. Switch model to carry on with another key.`,
        )
      : new Error(`Add ${withArticle(this.kindOf(provider).name)} key in Settings to use this model.`)
  }

  /** Where a local app was found, or null before Connect. */
  private local(provider: LocalProvider): LocalConnection | null {
    return this.state.connection<LocalConnection>(provider.id)
  }

  /**
   * A CLI model with its context limits and capabilities from the catalogue, looked up by the
   * model an alias stands for. Not the rest: its description comes from the CLI, and a plan has
   * no per-token price.
   */
  private fromCatalogue(model: ModelInfo): ModelInfo {
    const { limits, capabilities } = this.catalogue.get({ ...model, modelId: model.resolvesTo ?? model.modelId })
    // What the CLI says itself (Claude Code's thinking levels) wins over the catalogue.
    const both = capabilities || model.capabilities ? { capabilities: { ...capabilities, ...model.capabilities } } : {}
    return { ...model, ...(limits ? { limits } : {}), ...both }
  }

  /** A keyed provider's models as saved, with what models.dev knows about each, apart from ones your key can't use. */
  private keyedModels(d: ApiKeyProvider): ModelInfo[] {
    const refused = new Set(this.state.refusedModels(d.id))
    return this.state
      .models(d.id)
      .filter((m) => !refused.has(m.modelId))
      .map((m) => withPdf(d, { ...m, ...this.catalogue.get(m) }))
  }

  /** The models the pickers list: all of them, or for a provider with a short list, the ones you chose. */
  private shown(d: ApiKeyProvider, models: ModelInfo[]): ModelInfo[] {
    if (!d.shortList) return models
    const ids = new Set(this.settings.settings.shownModels[d.id] ?? d.shortList(models))
    return models.filter((m) => ids.has(m.modelId))
  }

  /**
   * A model's price: models.dev's, or the provider's own list's when models.dev doesn't have it
   * (OpenRouter's, and a local app's $0).
   */
  private priceOf(provider: ProviderDefinition, ref: ModelRef): ModelPrice | undefined {
    return (
      this.catalogue.get(ref).price ?? this.state.models(provider.id).find((m) => sameModel(m, ref))?.price ?? undefined
    )
  }

  /** Whether the model thinks, as models.dev or the provider's own list says. */
  private thinks(provider: ProviderDefinition, ref: ModelRef): boolean {
    const listed = this.state.models(provider.id).find((m) => sameModel(m, ref))
    return (this.catalogue.get(ref).capabilities?.reasoning ?? listed?.capabilities?.reasoning) === true
  }

  private find(providerId: ProviderId): ProviderDefinition {
    const provider = this.lookup(providerId)
    if (!provider) throw new Error(`pockagent doesn’t know a provider called ${providerId}.`)
    return provider
  }

  /**
   * A provider by ID. An extra key you've removed (8.16a) is still found, as its kind without a key,
   * so a chat on it still knows what its model can do, and says the key was removed when you send.
   */
  private lookup(providerId: ProviderId): ProviderDefinition | undefined {
    const found = this.all.find((d) => d.id === providerId)
    if (found || !isExtraKey(providerId)) return found
    const kind = this.definitions.find((d) => d.id === providerKind(providerId))
    if (kind?.auth !== 'api-key') return undefined
    return { ...kind, id: providerId, name: keyLabel(kind.name, this.settings.settings.accounts[providerId]?.name) }
  }

  /** The provider a key is for, as defined: Anthropic for Anthropic · Work. */
  private kindOf(provider: ProviderDefinition): ProviderDefinition {
    return this.definitions.find((d) => d.id === providerKind(provider.id)) ?? provider
  }

  private async refresh(provider: ProviderDefinition): Promise<void> {
    if (provider.auth === 'api-key') return this.refreshKeyed(provider)
    if (provider.auth === 'local') return void (await this.refreshLocal(provider))
    return this.refreshCli(provider)
  }

  /**
   * Lists a connected local app's models again. When it doesn't answer, it stays connected with
   * the models it had, and says so: the app is often just closed. Resolves to whether it answered.
   */
  private async refreshLocal(provider: LocalProvider): Promise<boolean> {
    const connection = this.local(provider)
    if (!connection) return false
    try {
      this.state.setModels(provider.id, await provider.listModels(connection.url))
      this.problems.delete(provider.id)
      return true
    } catch (error) {
      this.problems.set(provider.id, classifyError(error).kind === 'not-running' ? 'Not running' : describeError(error))
      return false
    }
  }

  private async refreshKeyed(provider: ApiKeyProvider): Promise<void> {
    const key = await this.secrets.get(provider.id)
    if (!key) return
    try {
      this.state.setModels(provider.id, ownModels(provider.id, await provider.listModels(key)))
    } catch {
      // Offline or a temporary error: the saved list is still fine.
    }
  }

  private async refreshCli(provider: CliProvider): Promise<void> {
    const saved = this.state.connection(provider.id)
    if (!saved) return
    try {
      const connection = await provider.check(saved)
      this.state.setConnection(provider.id, connection)
      this.state.setModels(provider.id, await provider.listModels(connection))
      this.problems.delete(provider.id)
    } catch (error) {
      this.problems.set(provider.id, describeError(error))
    }
  }
}

/** A key's models, named as its own: a provider lists them under its kind's ID (8.16a). */
const ownModels = (providerId: ProviderId, models: ModelInfo[]): ModelInfo[] =>
  models.map((m) => (m.providerId === providerId ? m : { ...m, providerId }))

/**
 * Whether the model gets PDFs whole: models.dev says it reads them, or its provider takes PDFs and
 * it reads images. models.dev leaves PDF input off some models that take it, like GPT-5.
 */
function withPdf(provider: ProviderDefinition, model: ModelInfo): ModelInfo {
  const pdf = !!model.capabilities?.pdf || (!!provider.readsPdf && !!model.capabilities?.vision)
  return { ...model, capabilities: { ...model.capabilities, pdf } }
}
