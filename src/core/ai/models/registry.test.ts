import { generateText } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import type { ModelRef, UsageEntry } from '@shared/types'
import { describe, expect, it, vi } from 'vitest'
import { AppState } from '../../settings/app-state'
import { SettingsStore } from '../../settings/settings-store'
import type { CatalogueEntry, ModelCatalogue } from './catalogue'
import type { ApiKeyProvider, CliProvider, ProviderDefinition } from './definition'
import { RequestRecorder } from '../recorder'
import { ProviderRegistry } from './registry'
import type { SecretStore } from './secret-store'

const model = new MockLanguageModelV4()
const label = { kind: 'reply', chatId: 'chat' } as const

const keyed: ApiKeyProvider = {
  id: 'keyed',
  name: 'Keyed',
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
) {
  const logged: UsageEntry[] = []
  const keys = new Map<string, string>()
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
    get: (ref: ModelRef) => (ref.modelId === 'alias' ? {} : entry),
    refresh: async () => false,
  } as unknown as ModelCatalogue
  const registry = new ProviderRegistry(
    definitions,
    secrets,
    new SettingsStore(null),
    new AppState(null),
    catalogue,
    new RequestRecorder(false),
    () => {},
    (entry) => logged.push(entry),
    now,
  )
  return { registry, keys, logged }
}

describe('ProviderRegistry', () => {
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

  it('connects a CLI provider and shows problems found later', async () => {
    const { registry } = setup()
    expect(await registry.connect('cli')).toBeNull()
    expect((await registry.list())[1]).toMatchObject({ connected: true, status: 'Signed in · Pro' })
    await registry.refreshModels()
    expect((await registry.list())[1]).toMatchObject({ connected: true, status: 'Signed out' })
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
      'Add an Keyed key',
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
    const cacheControl = { type: 'ephemeral', ttl: '5m' }
    expect(breakpoints.doGenerateCalls[0]!.prompt.map((m) => m.providerOptions)).toEqual([
      { anthropic: { cacheControl } },
      { anthropic: { cacheControl } },
    ])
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
})
