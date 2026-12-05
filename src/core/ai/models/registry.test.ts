import { MockLanguageModelV4 } from 'ai/test'
import type { ModelRef } from '@shared/types'
import { describe, expect, it, vi } from 'vitest'
import { AppState } from '../../settings/app-state'
import { SettingsStore } from '../../settings/settings-store'
import type { CatalogueEntry, ModelCatalogue } from './catalogue'
import type { ApiKeyProvider, CliProvider } from './definition'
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

function setup(now: () => number = Date.now) {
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
  }
  const catalogue = {
    get: (ref: ModelRef) => (ref.modelId === 'alias' ? {} : entry),
    refresh: async () => false,
  } as unknown as ModelCatalogue
  const registry = new ProviderRegistry(
    [keyed, cli],
    secrets,
    new SettingsStore(null),
    new AppState(null),
    catalogue,
    new RequestRecorder(false),
    () => {},
    now,
  )
  return { registry, keys }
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
      },
    ])
  })

  it('gives CLI models only their limits from the catalogue, finding an alias by what it stands for', async () => {
    const { registry } = setup()
    await registry.connect('cli')
    const limits = { context: 200000, output: 64000 }
    expect(await registry.models()).toEqual([
      { providerId: 'cli', modelId: 'c-1', name: 'C1', billing: 'plan', limits },
      { providerId: 'cli', modelId: 'alias', name: 'Alias', billing: 'plan', resolvesTo: 'c-2', limits },
    ])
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
})
