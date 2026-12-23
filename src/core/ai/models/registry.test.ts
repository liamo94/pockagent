import { classifyError } from '../errors'
import { APICallError, generateText } from 'ai'
import type { TranscriptionModelV4 } from '@ai-sdk/provider'
import { MockLanguageModelV4 } from 'ai/test'
import type { ModelRef, UsageEntry } from '@shared/types'
import { describe, expect, it, vi } from 'vitest'
import { AppState } from '../../settings/app-state'
import { SettingsStore } from '../../settings/settings-store'
import type { CatalogueEntry, ModelCatalogue } from './catalogue'
import {
  SignedOut,
  type ApiKeyProvider,
  type CliProvider,
  type LocalProvider,
  type ProviderDefinition,
} from './definition'
import { notRunning } from './providers/local'
import { RequestRecorder } from '../recorder'
import { ProviderRegistry } from './registry'
import type { SecretStore } from './secret-store'

const model = new MockLanguageModelV4()
const label = { kind: 'reply', chatId: 'chat' } as const

const keyed: ApiKeyProvider = {
  id: 'keyed',
  name: 'Keyed',
  logo: { d: '' },
  auth: 'api-key',
  billing: 'per-token',
  keyUrl: 'https://example.com',
  keyPlaceholder: 'k-…',
  listModels: async (key) => {
    if (key !== 'good') throw new Error('Bad key')
    return [{ providerId: 'keyed', modelId: 'k-1', name: 'K1' }]
  },
  languageModel: () => model,
}

const cli: CliProvider<{ account: string }> = {
  id: 'cli',
  name: 'Some CLI',
  logo: { d: '' },
  auth: 'cli',
  billing: 'plan',
  about: 'Uses your plan.',
  connect: async () => ({ account: 'Pro' }),
  check: vi.fn(async () => {
    throw new Error('Signed out')
  }),
  describe: (c) => `Signed in · ${c.account}`,
  listModels: async () => [
    { providerId: 'cli', modelId: 'c-1', name: 'C1', billing: 'plan' },
    { providerId: 'cli', modelId: 'alias', name: 'Alias', billing: 'plan', resolvesTo: 'c-2' },
  ],
  languageModel: () => model,
}

function setup(
  now: () => number = Date.now,
  definitions: ProviderDefinition[] = [keyed, cli],
  capabilities?: CatalogueEntry['capabilities'],
  known: (ref: ModelRef) => boolean = (ref) => ref.modelId !== 'alias',
) {
  const logged: UsageEntry[] = []
  const keys = new Map<string, string>()
  const settings = new SettingsStore(null)
  const secrets: SecretStore = {
    get: async (id) => keys.get(id) ?? null,
    set: async (id, key) => void keys.set(id, key),
    remove: async (id) => void keys.delete(id),
    hint: async (id) => keys.get(id)?.slice(-4) ?? null,
  }
  const entry: CatalogueEntry = {
    about: 'From the catalogue',
    price: { input: 1, output: 5 },
    limits: { context: 200000, output: 64000 },
    ...(capabilities ? { capabilities } : {}),
  }
  const catalogue = {
    get: (ref: ModelRef) => (known(ref) ? entry : {}),
    refresh: async () => false,
  } as unknown as ModelCatalogue
  const registry = new ProviderRegistry(
    definitions,
    secrets,
    settings,
    new AppState(null),
    catalogue,
    new RequestRecorder(false),
    () => {},
    (entry) => logged.push(entry),
    now,
  )
  return { registry, keys, logged, settings }
}

describe('ProviderRegistry', () => {
  it('hides a model once the provider says your key can’t use it, until the key changes', async () => {
    const retired = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new APICallError({
          message: 'Not found',
          url: 'https://example.com',
          requestBodyValues: {},
          statusCode: 404,
          responseBody: JSON.stringify({
            error: { code: 404, message: 'This model is no longer available to new users.' },
          }),
        })
      },
    })
    const provider: ApiKeyProvider = {
      ...keyed,
      listModels: async () => [
        { providerId: 'keyed', modelId: 'old', name: 'Old' },
        { providerId: 'keyed', modelId: 'new', name: 'New' },
      ],
      languageModel: (_key, modelId) => (modelId === 'old' ? retired : model),
    }
    const { registry } = setup(Date.now, [provider])
    await registry.addKey('keyed', 'good')
    const listed = async () => (await registry.listedModels()).map((m) => m.modelId)
    expect(await listed()).toEqual(['old', 'new'])
    const old = await registry.languageModel({ providerId: 'keyed', modelId: 'old' }, label)
    await expect(generateText({ model: old, prompt: 'hi', maxRetries: 0 })).rejects.toThrow()
    expect(await listed()).toEqual(['new'])
    expect((await registry.models()).map((m) => m.modelId)).toEqual(['new'])
    await registry.addKey('keyed', 'good')
    expect(await listed()).toEqual(['old', 'new'])
  })

  it('tests a key before saving it', async () => {
    const { registry, keys } = setup()
    expect(await registry.addKey('keyed', 'bad')).toBe('Bad key')
    expect(keys.size).toBe(0)
    expect(await registry.addKey('keyed', ' good ')).toBeNull()
    expect((await registry.list())[0]).toMatchObject({ connected: true, status: 'Key ending good' })
    expect(await registry.models()).toEqual([
      {
        providerId: 'keyed',
        modelId: 'k-1',
        name: 'K1',
        about: 'From the catalogue',
        price: { input: 1, output: 5 },
        limits: { context: 200000, output: 64000 },
        capabilities: { pdf: false },
      },
    ])
  })

  it('gives a model PDFs whole when models.dev says it reads them, or its provider takes them and it reads images', async () => {
    const pdfOf = async (provider: ApiKeyProvider, capabilities: CatalogueEntry['capabilities']) => {
      const { registry } = setup(Date.now, [provider], capabilities)
      await registry.addKey('keyed', 'good')
      return (await registry.models())[0]?.capabilities?.pdf
    }
    expect(await pdfOf(keyed, { pdf: true })).toBe(true)
    expect(await pdfOf(keyed, { vision: true, pdf: false })).toBe(false)
    expect(await pdfOf({ ...keyed, readsPdf: true }, { vision: true, pdf: false })).toBe(true)
    expect(await pdfOf({ ...keyed, readsPdf: true }, { vision: false })).toBe(false)
  })

  it('gives CLI models only their limits and capabilities from the catalogue, finding an alias by what it stands for', async () => {
    const { registry } = setup()
    await registry.connect('cli')
    const limits = { context: 200000, output: 64000 }
    expect(await registry.models()).toEqual([
      { providerId: 'cli', modelId: 'c-1', name: 'C1', billing: 'plan', limits, capabilities: { pdf: false } },
      {
        providerId: 'cli',
        modelId: 'alias',
        name: 'Alias',
        billing: 'plan',
        resolvesTo: 'c-2',
        limits,
        capabilities: { pdf: false },
      },
    ])
  })

  it('lets what a CLI says about its model win over the catalogue', async () => {
    // Claude Code says which models take a thinking level; one that doesn't, doesn't think for us.
    const says: ProviderDefinition = {
      ...cli,
      listModels: async () => [
        { providerId: 'cli', modelId: 'c-1', name: 'C1', billing: 'plan' as const, capabilities: { reasoning: false } },
      ],
    }
    const { registry } = setup(Date.now, [keyed, says], { reasoning: true, vision: true })
    await registry.connect('cli')
    expect((await registry.models())[0]!.capabilities).toEqual({ reasoning: false, vision: true, pdf: false })
  })

  it('lets what a key provider’s list says win over the catalogue too (xAI’s thinking levels, 12.9)', async () => {
    const says: ApiKeyProvider = {
      ...keyed,
      listModels: async () => [
        {
          providerId: 'keyed',
          modelId: 'k-1',
          name: 'K1',
          capabilities: { reasoning: true, reasoningLevels: ['low'] },
        },
      ],
    }
    const { registry } = setup(Date.now, [says], { reasoning: true, vision: true })
    await registry.addKey('keyed', 'good')
    expect((await registry.models())[0]!.capabilities).toEqual({
      reasoning: true,
      reasoningLevels: ['low'],
      vision: true,
      pdf: false,
    })
  })

  it('connects a CLI provider and shows problems found later', async () => {
    const { registry } = setup()
    expect(await registry.connect('cli')).toBeNull()
    expect((await registry.list())[1]).toMatchObject({ connected: true, status: 'Signed in · Pro' })
    await registry.refreshModels()
    expect((await registry.list())[1]).toMatchObject({ connected: true, status: 'Signed out' })
  })

  it('finds Claude Code and Codex signed in on this Mac, without connecting them (12.16)', async () => {
    const signedOut = { ...cli, id: 'codex', connect: async () => Promise.reject(new SignedOut('Signed out')) }
    const { registry } = setup(Date.now, [keyed, cli, { ...cli, id: 'claude-code' }, signedOut])
    expect(await registry.detect()).toEqual(['claude-code'])
    expect((await registry.list()).some((p) => p.connected)).toBe(false)
    // Once connected, it isn't offered again.
    await registry.connect('claude-code')
    expect(await registry.detect()).toEqual([])
  })

  it('refreshes again only once the last refresh is old enough', async () => {
    let time = 0
    const { registry } = setup(() => time)
    await registry.connect('cli')
    const check = vi.mocked(cli.check)
    check.mockClear()

    await registry.refreshIfStale(100) // never refreshed yet
    time = 50
    await registry.refreshIfStale(100)
    expect(check).toHaveBeenCalledOnce()

    time = 150
    await Promise.all([registry.refreshIfStale(100), registry.refreshModels()]) // shared, not run twice
    expect(check).toHaveBeenCalledTimes(2)
  })

  it('explains what to do when a model can’t be used yet', async () => {
    const { registry } = setup()
    await expect(registry.languageModel({ providerId: 'keyed', modelId: 'k-1' }, label)).rejects.toThrow(
      'Add a Keyed key',
    )
    await expect(registry.languageModel({ providerId: 'cli', modelId: 'c-1' }, label)).rejects.toThrow(
      'Connect Some CLI',
    )
  })

  it('picks a default from connected providers', async () => {
    const { registry } = setup()
    expect(await registry.defaultModel()).toBeNull()
    await registry.connect('cli')
    expect(await registry.defaultModel()).toEqual({ providerId: 'cli', modelId: 'c-1' })
  })

  it('adds cache breakpoints only for a provider that needs them', async () => {
    const answering = () =>
      new MockLanguageModelV4({
        doGenerate: {
          content: [{ type: 'text', text: 'Hi' }],
          finishReason: { unified: 'stop', raw: undefined },
          usage: {
            inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 1, text: 1, reasoning: 0 },
          },
          warnings: [],
        },
      })
    const plain = answering()
    const breakpoints = answering()
    const caching: ApiKeyProvider = {
      ...keyed,
      id: 'caching',
      cacheBreakpoints: true,
      languageModel: () => breakpoints,
    }
    const { registry, keys } = setup(Date.now, [{ ...keyed, languageModel: () => plain }, caching])
    keys.set('keyed', 'good').set('caching', 'good')

    for (const providerId of ['keyed', 'caching']) {
      const model = await registry.languageModel({ providerId, modelId: 'k-1' }, label)
      await generateText({ model, instructions: 'Be brief.', prompt: 'Hello' })
    }
    expect(plain.doGenerateCalls[0]!.prompt.map((m) => m.providerOptions)).toEqual([undefined, undefined])
    // For an hour, Settings' default.
    const cacheControl = { type: 'ephemeral', ttl: '1h' }
    expect(breakpoints.doGenerateCalls[0]!.prompt.map((m) => m.providerOptions)).toEqual([
      { anthropic: { cacheControl } },
      { anthropic: { cacheControl } },
    ])
  })

  it('asks a router’s model whether it needs breakpoints, and keeps the chat on one host (7.9)', async () => {
    const answering = () =>
      new MockLanguageModelV4({
        doGenerate: {
          content: [{ type: 'text', text: 'Hi' }],
          finishReason: { unified: 'stop', raw: undefined },
          usage: {
            inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 1, text: 1, reasoning: 0 },
          },
          warnings: [],
        },
      })
    const models: Record<string, MockLanguageModelV4> = { 'maker/claude': answering(), 'maker/other': answering() }
    const router: ApiKeyProvider = {
      ...keyed,
      id: 'router',
      cacheBreakpoints: (modelId) => modelId.endsWith('claude'),
      sameHost: (chatId) => ({ router: { session: chatId } }),
      languageModel: (_key, modelId) => models[modelId]!,
    }
    const { registry, keys } = setup(Date.now, [router])
    keys.set('router', 'good')
    for (const modelId of Object.keys(models)) {
      const model = await registry.languageModel({ providerId: 'router', modelId }, label)
      await generateText({ model, instructions: 'Be brief.', prompt: 'Hello' })
    }
    const call = (modelId: string) => models[modelId]!.doGenerateCalls[0]!
    expect(call('maker/claude').prompt.map((m) => m.providerOptions)).toEqual([
      { anthropic: { cacheControl: { type: 'ephemeral', ttl: '1h' } } },
      { anthropic: { cacheControl: { type: 'ephemeral', ttl: '1h' } } },
    ])
    expect(call('maker/other').prompt.map((m) => m.providerOptions)).toEqual([undefined, undefined])
    // Every model on the router keeps to one host: implicit caches are per host too.
    expect(call('maker/claude').providerOptions).toEqual({ router: { session: label.chatId } })
    expect(call('maker/other').providerOptions).toEqual({ router: { session: label.chatId } })
  })

  it('asks a model that thinks to show its thinking in chat replies, and only there (7.18)', async () => {
    const answering = () =>
      new MockLanguageModelV4({
        doGenerate: {
          content: [{ type: 'text', text: 'Hi' }],
          finishReason: { unified: 'stop', raw: undefined },
          usage: {
            inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 1, text: 1, reasoning: 0 },
          },
          warnings: [],
        },
      })
    const send = async (thinks: boolean, kind: 'reply' | 'title') => {
      const answer = answering()
      const showing: ApiKeyProvider = {
        ...keyed,
        showThinking: (params, modelId) => ({ ...params, providerOptions: { keyed: { show: modelId } } }),
        languageModel: () => answer,
      }
      const { registry, keys } = setup(Date.now, [showing], { reasoning: thinks })
      keys.set('keyed', 'good')
      const model = await registry.languageModel({ providerId: 'keyed', modelId: 'k-1' }, { kind, chatId: 'chat' })
      await generateText({ model, prompt: 'Hello' })
      return answer.doGenerateCalls[0]!.providerOptions
    }
    expect(await send(true, 'reply')).toEqual({ keyed: { show: 'k-1' } })
    expect(await send(true, 'title')).toBeUndefined()
    expect(await send(false, 'reply')).toBeUndefined()
  })

  it('counts a chat with an API provider’s counting endpoint, and never a harness’s', async () => {
    const counter = { url: (url: string) => `${url}/count`, fields: ['model'], read: () => 0 }
    const { registry, keys } = setup(Date.now, [{ ...keyed, tokenCounter: counter }, cli])
    keys.set('keyed', 'good')
    expect(registry.counting('keyed')).toEqual({ chatSize: true, exact: true })
    // Claude Code's counts include its own prompt, so they aren't the chat's size.
    expect(registry.counting('cli')).toEqual({ chatSize: false, exact: false })
    expect(
      await registry.countTokens({ providerId: 'cli', modelId: 'c-1' }, { instructions: undefined, messages: [] }),
    ).toBeNull()
  })

  it('logs the usage of every call it hands out a model for, titles included', async () => {
    const titler = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text', text: 'A title' }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: {
          inputTokens: { total: 20, noCache: 20, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 3, text: 3, reasoning: 0 },
        },
        warnings: [],
      }),
    })
    const { registry, keys, logged } = setup(Date.now, [{ ...keyed, languageModel: () => titler }])
    keys.set('keyed', 'good')
    const ref = { providerId: 'keyed', modelId: 'k-1' }
    await generateText({
      model: await registry.languageModel(ref, { kind: 'title', chatId: 'chat' }),
      prompt: 'Name it',
    })
    expect(logged).toEqual([
      expect.objectContaining({
        chatId: 'chat',
        kind: 'title',
        model: ref,
        // With the catalogue's price, so the dashboard can say what it cost.
        usage: expect.objectContaining({ inputTokens: 20, outputTokens: 3, price: { input: 1, output: 5 } }),
      }),
    ])
  })

  describe('a provider with more models than a picker can show', () => {
    const priced = { input: 3, output: 15 }
    const router: ApiKeyProvider = {
      ...keyed,
      id: 'router',
      name: 'Router',
      listModels: async () => [
        { providerId: 'router', modelId: 'a/one', name: 'One', price: priced },
        { providerId: 'router', modelId: 'b/two', name: 'Two' },
        { providerId: 'router', modelId: 'c/three', name: 'Three' },
      ],
      shortList: () => ['a/one'],
    }
    const make = (provider = router) => {
      const made = setup(Date.now, [provider], undefined, () => false)
      made.keys.set('router', 'good')
      return made
    }

    it('lists its short list until you choose, and Reset goes back to it', async () => {
      const { registry } = make()
      await registry.addKey('router', 'good')
      const listed = async () => (await registry.list())[0]!.models.map((m) => m.modelId)
      expect((await registry.list())[0]).toMatchObject({ choosesModels: true })
      expect(await listed()).toEqual(['a/one'])
      registry.showModels('router', ['b/two', 'c/three'])
      expect(await listed()).toEqual(['b/two', 'c/three'])
      expect((await registry.allModels('router')).map((m) => m.modelId)).toEqual(['a/one', 'b/two', 'c/three'])
      registry.showModels('router', null)
      expect(await listed()).toEqual(['a/one'])
    })

    it('still knows a model it doesn’t list, for a chat already on it, but never defaults to one', async () => {
      const { registry } = make()
      await registry.addKey('router', 'good')
      expect((await registry.models()).map((m) => m.modelId)).toEqual(['a/one', 'b/two', 'c/three'])
      expect(await registry.defaultModel()).toEqual({ providerId: 'router', modelId: 'a/one' })
    })

    it('gives side jobs only the models it lists, so a title never goes to one you didn’t pick', async () => {
      const { registry } = make()
      await registry.addKey('router', 'good')
      expect((await registry.listedModels()).map((m) => m.modelId)).toEqual(['a/one'])
    })

    it('prices a call from its own list when models.dev doesn’t know the model', async () => {
      const titler = new MockLanguageModelV4({
        doGenerate: async () => ({
          content: [{ type: 'text', text: 'A title' }],
          finishReason: { unified: 'stop', raw: 'stop' },
          usage: {
            inputTokens: { total: 20, noCache: 20, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 3, text: 3, reasoning: 0 },
          },
          warnings: [],
        }),
      })
      const { registry, logged } = make({ ...router, languageModel: () => titler })
      await registry.addKey('router', 'good')
      await generateText({
        model: await registry.languageModel({ providerId: 'router', modelId: 'a/one' }, label),
        prompt: 'hi',
      })
      expect(logged[0]?.usage.price).toEqual(priced)
    })
  })

  describe('an app serving models on this Mac', () => {
    const answering = { value: true }
    const seen: { url: string; info?: unknown }[] = []
    const replying = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text', text: 'Hi' }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: {
          inputTokens: { total: 5, noCache: 5, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        },
        warnings: [],
      }),
    })
    const local: LocalProvider = {
      id: 'local',
      name: 'Local',
      logo: { d: '' },
      auth: 'local',
      billing: 'local',
      about: 'On this Mac.',
      defaultUrl: 'http://localhost:9',
      appName: 'Local',
      startCommand: ['local', 'serve'],
      startHint: 'Open it.',
      listModels: async () => {
        if (!answering.value) throw notRunning(local)
        return [
          {
            providerId: 'local',
            modelId: 'l-1',
            name: 'L1',
            billing: 'local',
            price: { input: 0, output: 0 },
            limits: { context: 8192 },
          },
        ]
      },
      languageModel: (url, _id, info) => {
        seen.push({ url, info })
        return replying
      },
    }
    const make = () => setup(Date.now, [local, keyed], undefined, () => false)

    it('connects at its usual address, or one you give, and says why it can’t', async () => {
      const { registry } = make()
      answering.value = false
      expect(await registry.connect('local')).toBe('Local isn’t running. Open it.')
      answering.value = true
      expect(await registry.connect('local', 'nope')).toBe('That isn’t an address, like http://localhost:11434.')
      expect(await registry.connect('local', 'http://studio.lan:9/')).toBeNull()
      expect((await registry.list())[0]).toMatchObject({
        auth: 'local',
        connected: true,
        address: 'http://studio.lan:9',
        defaultAddress: 'http://localhost:9',
        status: 'Running at http://studio.lan:9',
      })
    })

    it('stays connected with its models when it stops, says so, and Start waits for it', async () => {
      const { registry } = make()
      answering.value = true
      await registry.connect('local')
      answering.value = false
      await registry.refreshModels()
      expect((await registry.list())[0]).toMatchObject({
        connected: true,
        status: 'Not running',
        models: [{ modelId: 'l-1' }],
      })

      const opened: unknown[] = []
      let pauses = 0
      const pause = async () => {
        if (++pauses === 2) answering.value = true
      }
      expect(await registry.start('local', async (...app) => void opened.push(app), 10_000, pause)).toBeNull()
      expect(opened).toEqual([['Local', ['local', 'serve']]])
      expect((await registry.list())[0]?.status).toBe('Running at http://localhost:9')
      answering.value = false
      expect(
        await registry.start(
          'local',
          async () => {},
          2000,
          async () => {},
        ),
      ).toBe('Local opened, but isn’t answering yet. Open it.')
    })

    it('hands out its model with what it listed, prices its calls at $0, and isn’t the default when others are', async () => {
      const { registry, keys, logged } = make()
      answering.value = true
      await registry.connect('local')
      await generateText({
        model: await registry.languageModel({ providerId: 'local', modelId: 'l-1' }, label),
        prompt: 'hi',
      })
      expect(seen.at(-1)).toMatchObject({ url: 'http://localhost:9', info: { limits: { context: 8192 } } })
      expect(logged.at(-1)?.usage.price).toEqual({ input: 0, output: 0 })
      expect(await registry.defaultModel()).toEqual({ providerId: 'local', modelId: 'l-1' })
      keys.set('keyed', 'good')
      await registry.addKey('keyed', 'good')
      expect(await registry.defaultModel()).toEqual({ providerId: 'keyed', modelId: 'k-1' })
    })

    describe('in local-only mode', () => {
      const connected = async () => {
        const made = make()
        answering.value = true
        await made.registry.connect('local')
        made.keys.set('keyed', 'good')
        await made.registry.addKey('keyed', 'good')
        made.settings.update({ localOnly: true, defaultModel: { providerId: 'keyed', modelId: 'k-1' } })
        return made
      }

      it('lists and defaults to only the models on this Mac', async () => {
        const { registry } = await connected()
        expect((await registry.list()).map((p) => [p.id, p.connected, p.models.length])).toEqual([
          ['local', true, 1],
          ['keyed', true, 0],
        ])
        expect((await registry.models()).map((m) => m.modelId)).toEqual(['l-1'])
        expect(await registry.defaultModel()).toEqual({ providerId: 'local', modelId: 'l-1' })
      })

      it('won’t send to a model on the internet, and says how to fix it', async () => {
        const { registry } = await connected()
        const error = await registry.languageModel({ providerId: 'keyed', modelId: 'k-1' }, label).catch((e) => e)
        expect(classifyError(error)).toEqual({
          kind: 'model-unavailable',
          message: 'Local only is on. Switch this chat to a model on this Mac to send.',
        })
        expect(await registry.languageModel({ providerId: 'local', modelId: 'l-1' }, label)).toBeTruthy()
      })

      it('won’t add a key, or reach an app at an address on the internet', async () => {
        const { registry, keys } = await connected()
        keys.clear()
        expect(await registry.addKey('keyed', 'good')).toBe(
          'Local only is on, and Keyed isn’t on this Mac. Turn it off in Settings → Privacy to add a key for it.',
        )
        expect(await registry.connect('local', 'https://ollama.example.com')).toBe(
          'Local only is on, and https://ollama.example.com isn’t on this Mac or your network.',
        )
        expect(await registry.connect('local', 'http://192.168.1.20:11434')).toBeNull()
      })
    })
  })
})

describe('several keys for one provider (8.16a)', () => {
  const used: string[] = []
  const twoModels = [
    { providerId: 'keyed', modelId: 'k-1', name: 'K1' },
    { providerId: 'keyed', modelId: 'k-2', name: 'K2' },
  ]
  const multi: ApiKeyProvider = {
    ...keyed,
    // A free key that lists fewer models, like Gemini's.
    listModels: async (key) => {
      if (!key.startsWith('good')) throw new Error('Bad key')
      return key === 'good-free' ? twoModels.slice(0, 1) : twoModels
    },
    languageModel: (key) => {
      used.push(key)
      return model
    },
    transcription: {
      modelId: 'listen',
      model: (key) => ({ key }) as unknown as TranscriptionModelV4,
    },
  }
  const ref = (providerId: string): ModelRef => ({ providerId, modelId: 'k-1' })

  it('adds a second key as a provider of its own, with its name, models and key', async () => {
    const { registry, settings } = setup(Date.now, [multi])
    expect(await registry.addKey('keyed', 'good')).toBeNull()
    expect(await registry.addKey('keyed', 'good-free', 'Work')).toBeNull()
    const list = await registry.list()
    expect(list.map((p) => [p.id, p.name])).toEqual([
      ['keyed', 'Keyed'],
      ['keyed~work', 'Keyed · Work'],
    ])
    expect(list[1]?.models.map((m) => `${m.providerId}/${m.modelId}`)).toEqual(['keyed~work/k-1'])
    expect(settings.settings.accounts).toEqual({ 'keyed~work': { name: 'Work' } })
    await registry.languageModel(ref('keyed~work'), label)
    expect(used.at(-1)).toBe('good-free')
    await registry.languageModel(ref('keyed'), label)
    expect(used.at(-1)).toBe('good')
    // Without a name, a key replaces the first.
    expect(await registry.addKey('keyed', 'good-new')).toBeNull()
    expect((await registry.list()).map((p) => p.id)).toEqual(['keyed', 'keyed~work'])
  })

  it('refuses a key saved already, and a name taken', async () => {
    const { registry } = setup(Date.now, [multi])
    await registry.addKey('keyed', 'good')
    expect(await registry.addKey('keyed', 'good', 'Work')).toBe('That key is saved already, as Keyed.')
    expect(await registry.addKey('keyed', 'good-2', 'Work')).toBeNull()
    expect(await registry.addKey('keyed', 'good-3', 'work')).toBe('You have a key called work already.')
  })

  it('keeps a removed key’s chats, which say so, and brings them back with its name', async () => {
    const { registry, settings } = setup(Date.now, [multi])
    await registry.addKey('keyed', 'good')
    await registry.addKey('keyed', 'good-2', 'Work')
    await registry.disconnect('keyed~work')
    expect((await registry.list()).map((p) => p.id)).toEqual(['keyed'])
    expect(settings.settings.accounts['keyed~work']).toEqual({ name: 'Work', removed: true })
    const error = await registry.languageModel(ref('keyed~work'), label).catch((e: unknown) => e)
    expect(classifyError(error)).toEqual({
      kind: 'model-unavailable',
      message: 'The Keyed · Work key was removed. Switch model to carry on with another key.',
    })
    // Opening its chat still works.
    expect(registry.counting('keyed~work')).toEqual({ chatSize: true, exact: false })
    expect(await registry.addKey('keyed', 'good-3', 'work')).toBeNull()
    expect((await registry.list()).map((p) => p.id)).toEqual(['keyed', 'keyed~work'])
    expect(settings.settings.accounts['keyed~work']).toEqual({ name: 'work' })
  })

  it('renames a key, and the first one too', async () => {
    const { registry } = setup(Date.now, [multi])
    await registry.addKey('keyed', 'good')
    expect(registry.renameKey('keyed', 'Personal')).toBeNull()
    await registry.addKey('keyed', 'good-2', 'Work')
    expect((await registry.list()).map((p) => p.name)).toEqual(['Keyed · Personal', 'Keyed · Work'])
    expect(registry.renameKey('keyed~work', 'personal')).toBe('You have a key called personal already.')
    expect(registry.renameKey('keyed~work', ' ')).toBe('Give the key a name, like Work.')
    expect(registry.renameKey('keyed', '')).toBeNull()
    expect((await registry.list()).map((p) => p.name)).toEqual(['Keyed', 'Keyed · Work'])
  })

  it('transcribes with the chat’s key first', async () => {
    const { registry } = setup(Date.now, [multi])
    await registry.addKey('keyed', 'good')
    await registry.addKey('keyed', 'good-2', 'Work')
    const key = async (prefer?: string) =>
      ((await registry.transcriptionModel(undefined, prefer))?.model as unknown as { key: string }).key
    expect(await key()).toBe('good')
    expect(await key('keyed~work')).toBe('good-2')
  })

  it('starts a second key with the models you chose for the first', async () => {
    const { registry, settings } = setup(Date.now, [{ ...multi, shortList: () => ['k-1'] }])
    await registry.addKey('keyed', 'good')
    registry.showModels('keyed', ['k-2'])
    await registry.addKey('keyed', 'good-2', 'Work')
    expect(settings.settings.shownModels['keyed~work']).toEqual(['k-2'])
    expect((await registry.list())[1]?.models.map((m) => m.modelId)).toEqual(['k-2'])
  })
})

describe('a second Claude Code login (8.16b)', () => {
  // Folders signed in, and to whom.
  const signedIn = new Map<string, string>()
  const urls: string[] = []
  const login = (): CliProvider<{ account: string; email: string; folder?: string }> => ({
    ...cli,
    connect: async (folder) => {
      const email = signedIn.get(folder ?? 'default')
      if (!email) throw new SignedOut('Not signed in there.')
      return { account: 'Pro', email, ...(folder ? { folder } : {}) }
    },
    check: async (c) => c,
    describe: (c) => `Signed in as ${c.email}`,
    languageModel: (c) => {
      used.push(c.folder ?? 'default')
      return model
    },
    logins: {
      folder: (slug) => `/home/.cli-${slug}`,
      signIn: (_first, folder, onUrl) => {
        onUrl('https://example.com/sign-in')
        return { done: Promise.resolve().then(() => void signedIn.set(folder, 'work@example.com')), stop: () => {} }
      },
      signedInAs: (c) => c.email,
    },
  })
  const used: string[] = []
  const ref = (providerId: string): ModelRef => ({ providerId, modelId: 'c-1' })

  it('signs a new login in, in a folder of its own, as a provider of its own', async () => {
    signedIn.clear()
    signedIn.set('default', 'me@example.com')
    const { registry, settings } = setup(Date.now, [login()])
    await registry.connect('cli')
    expect(await registry.addLogin('cli', 'Work', (url) => urls.push(url))).toBeNull()
    expect(urls.at(-1)).toBe('https://example.com/sign-in')
    const list = await registry.list()
    expect(list.map((p) => [p.id, p.name, p.status])).toEqual([
      ['cli', 'Some CLI', 'Signed in as me@example.com'],
      ['cli~work', 'Some CLI · Work', 'Signed in as work@example.com'],
    ])
    expect(list[1]).toMatchObject({ kindName: 'Some CLI', keyName: 'Work', folder: '/home/.cli-work' })
    expect(list[1]?.models.map((m) => m.providerId)).toEqual(['cli~work', 'cli~work'])
    expect(settings.settings.accounts).toEqual({ 'cli~work': { name: 'Work', folder: '/home/.cli-work' } })
    await registry.languageModel(ref('cli~work'), label)
    expect(used.at(-1)).toBe('/home/.cli-work')
  })

  it('refuses the same account twice, and a folder another login uses', async () => {
    signedIn.clear()
    signedIn.set('default', 'me@example.com')
    signedIn.set('/elsewhere', 'me@example.com')
    const { registry } = setup(Date.now, [login()])
    await registry.connect('cli')
    expect(await registry.addLogin('cli', 'Other', () => {}, '/elsewhere')).toBe(
      'That’s the account Some CLI is signed in to already, me@example.com.',
    )
    expect(await registry.addLogin('cli', 'Work', () => {})).toBeNull()
    expect(await registry.addLogin('cli', 'Again', () => {}, '/home/.cli-work')).toBe(
      'Some CLI · Work uses that folder already.',
    )
    expect(await registry.addLogin('cli', 'work', () => {})).toBe('You have a login called work already.')
  })

  it('forgets a removed login, whose chats say so, and picks its folder back up', async () => {
    signedIn.clear()
    signedIn.set('default', 'me@example.com')
    const { registry, settings } = setup(Date.now, [login()])
    await registry.connect('cli')
    await registry.addLogin('cli', 'Work', () => {})
    await registry.disconnect('cli~work')
    expect((await registry.list()).map((p) => p.id)).toEqual(['cli'])
    const error = await registry.languageModel(ref('cli~work'), label).catch((e: unknown) => e)
    expect(classifyError(error)).toEqual({
      kind: 'model-unavailable',
      message: 'The Some CLI · Work login was removed. Switch model to carry on with another login.',
    })
    // Still signed in there: adding it again needs no sign-in.
    urls.length = 0
    expect(await registry.addLogin('cli', 'Work', (url) => urls.push(url))).toBeNull()
    expect(urls).toEqual([])
    expect(settings.settings.accounts['cli~work']).toEqual({ name: 'Work', folder: '/home/.cli-work' })
  })

  it('needs the first login connected', async () => {
    const { registry } = setup(Date.now, [login()])
    expect(await registry.addLogin('cli', 'Work', () => {})).toBe('Connect Some CLI first.')
  })
})

describe('stopping a new login’s sign-in (8.16b)', () => {
  it('stops it before the browser opens, as well as after', async () => {
    let started = 0
    const slow: CliProvider<{ account: string; folder?: string }> = {
      ...cli,
      connect: async (folder) => {
        if (folder) throw new SignedOut('Not signed in there.')
        return { account: 'Pro' }
      },
      logins: {
        folder: (slug) => `/home/.cli-${slug}`,
        signIn: () => {
          started++
          let stop = (): void => {}
          return { done: new Promise((_, reject) => (stop = () => reject(new Error('Stopped.')))), stop }
        },
        signedInAs: () => undefined,
      },
    }
    const { registry } = setup(Date.now, [slow])
    await registry.connect('cli')
    const early = registry.addLogin('cli', 'Work', () => {})
    registry.stopSignIn()
    expect(await early).toBe('Signing in was stopped.')
    expect(started).toBe(0)
    const late = registry.addLogin('cli', 'Work', () => {})
    await new Promise((done) => setTimeout(done, 0))
    expect(await registry.addLogin('cli', 'Home', () => {})).toBe('Finish signing in to the other login first.')
    registry.stopSignIn()
    expect(await late).toBe('Stopped.')
    expect(started).toBe(1)
  })
})

describe('image models (14.6)', () => {
  const drawer = (id: string): ApiKeyProvider => ({
    ...keyed,
    id,
    name: id,
    images: {
      modelId: `${id}-image`,
      name: `${id} Image`,
      price: { input: 0, output: 0, image: 0.04 },
      model: (key) => ({ key }) as never,
    },
  })
  const mockCli: CliProvider<{ account: string }> = {
    ...cli,
    id: 'mock',
    images: { modelId: 'mock-image', name: 'Mock Image', model: () => ({ mock: true }) as never },
  }

  it('lists the keyed ones, Mock’s last, and uses the one picked while it’s there', async () => {
    const { registry, keys, settings } = setup(Date.now, [mockCli, drawer('first'), drawer('second'), keyed])
    expect(await registry.imageModels()).toEqual([])
    expect(await registry.imageModel(null)).toBeNull()
    keys.set('second', 'k2')
    keys.set('first', 'k1')
    keys.set('keyed', 'k')
    vi.mocked(cli.check).mockResolvedValueOnce({ account: 'Pro' })
    await registry.connect('mock')
    const listed = await registry.imageModels()
    expect(listed.map((c) => c.ref)).toEqual([
      { providerId: 'first', modelId: 'first-image' },
      { providerId: 'second', modelId: 'second-image' },
      { providerId: 'mock', modelId: 'mock-image' },
    ])
    expect(listed[0]).toMatchObject({ name: 'first Image', price: { image: 0.04 }, model: { key: 'k1' } })
    expect((await registry.imageModel('second'))?.ref.providerId).toBe('second')
    // A pick whose key is gone falls back to the first there is.
    keys.delete('second')
    expect((await registry.imageModel('second'))?.ref.providerId).toBe('first')
    // Only on this Mac means no picture leaves for a provider.
    settings.update({ localOnly: true })
    expect(await registry.imageModels()).toEqual([])
  })
})

describe('embedding models (14.8)', () => {
  const embedder = (id: string): ApiKeyProvider => ({
    ...keyed,
    id,
    name: id,
    embeddings: {
      modelId: `${id}-embed`,
      name: `${id} Embed`,
      price: { input: 0.02, output: 0 },
      dimensions: 512,
      model: (key) => ({ key }) as never,
    },
  })
  const app = { value: true }
  const local: LocalProvider = {
    id: 'local',
    name: 'Local',
    logo: { d: '' },
    auth: 'local',
    billing: 'local',
    about: 'On this Mac.',
    defaultUrl: 'http://localhost:9',
    appName: 'Local',
    startHint: 'Open it.',
    listModels: async () => [{ providerId: 'local', modelId: 'l-1', name: 'L1', billing: 'local' }],
    languageModel: () => model,
    embeddingModels: async () => {
      if (!app.value) throw notRunning(local)
      return [{ modelId: 'nomic-embed-text:latest', name: 'nomic-embed-text' }]
    },
    embeddingModel: (url, modelId) => ({ url, modelId }) as never,
  }
  const mockCli: CliProvider<{ account: string }> = {
    ...cli,
    id: 'mock',
    embeddings: { modelId: 'mock-embed', name: 'Mock Embed', model: () => ({ mock: true }) as never },
  }

  it('lists the Mac’s first, then each key’s, then Mock’s', async () => {
    const { registry, keys } = setup(Date.now, [mockCli, embedder('openai'), local, embedder('gemini'), keyed])
    expect(await registry.embeddingModels()).toEqual([])
    expect(await registry.embeddingModel(null)).toBeNull()
    keys.set('gemini', 'g')
    keys.set('openai', 'o')
    keys.set('keyed', 'k')
    vi.mocked(cli.check).mockResolvedValueOnce({ account: 'Pro' })
    await registry.connect('mock')
    app.value = true
    await registry.connect('local')
    const listed = await registry.embeddingModels()
    expect(listed.map((c) => [c.ref.providerId, c.ref.modelId, c.local])).toEqual([
      ['local', 'nomic-embed-text:latest', true],
      ['openai', 'openai-embed', false],
      ['gemini', 'gemini-embed', false],
      ['mock', 'mock-embed', false],
    ])
    // Free on the Mac, so it shows as $0 rather than no known price.
    expect(listed[0]).toMatchObject({ price: { input: 0, output: 0 }, model: { url: 'http://localhost:9' } })
    expect(listed[1]).toMatchObject({ dimensions: 512, price: { input: 0.02 }, model: { key: 'o' } })
    expect((await registry.embeddingModel(null))?.ref.providerId).toBe('local')
  })

  it('never swaps a picked model that can’t be had for another', async () => {
    const { registry, keys, settings } = setup(Date.now, [embedder('openai'), local])
    keys.set('openai', 'o')
    app.value = true
    await registry.connect('local')
    const picked = { providerId: 'local', modelId: 'nomic-embed-text:latest' }
    expect((await registry.embeddingModel(picked))?.ref).toEqual(picked)
    // Its app stopped: nothing, rather than sending your files to OpenAI instead.
    app.value = false
    expect(await registry.embeddingModel(picked)).toBeNull()
    expect((await registry.embeddingModel(null))?.ref.providerId).toBe('openai')
    // Local only: only the Mac's, whatever keys there are.
    app.value = true
    settings.update({ localOnly: true })
    expect((await registry.embeddingModels()).map((c) => c.ref.providerId)).toEqual(['local'])
    expect(await registry.embeddingModel({ providerId: 'openai', modelId: 'openai-embed' })).toBeNull()
  })
})
