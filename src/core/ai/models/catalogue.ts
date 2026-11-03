import type { ModelCapabilities, ModelPrice, ModelRef, ProviderId } from '@shared/types'
import { readJson, writeJson } from '../../lib/json-file'

/**
 * Rough prices, one-line descriptions and capabilities from models.dev, a community-maintained
 * catalogue. Providers' own model lists don't include these, so this is the best free source.
 * A guide, not a bill.
 */
const SOURCE = 'https://models.dev/api.json'
const MAX_AGE = 24 * 60 * 60 * 1000

export interface CatalogueEntry {
  price?: ModelPrice
  about?: string
  capabilities?: ModelCapabilities
}

type Entries = Partial<Record<ProviderId, Record<string, CatalogueEntry>>>

interface Cache {
  fetchedAt: number
  entries: Entries
}

interface RawModel {
  description?: unknown
  cost?: { input?: unknown; output?: unknown }
  reasoning?: unknown
  tool_call?: unknown
  modalities?: { input?: unknown }
}

function capabilitiesOf(model: RawModel): ModelCapabilities | undefined {
  const found: ModelCapabilities = {}
  if (typeof model.reasoning === 'boolean') found.reasoning = model.reasoning
  if (typeof model.tool_call === 'boolean') found.tools = model.tool_call
  if (Array.isArray(model.modalities?.input)) found.vision = model.modalities.input.includes('image')
  return Object.keys(found).length > 0 ? found : undefined
}

/**
 * Keeps just what we show from the full models.dev file, for the providers we use.
 * `catalogueIds` maps our provider ID to its name on models.dev.
 */
export function extractEntries(catalogue: unknown, catalogueIds: Record<ProviderId, string>): Entries {
  const entries: Entries = {}
  for (const [providerId, catalogueId] of Object.entries(catalogueIds)) {
    const models = (catalogue as Record<string, { models?: Record<string, RawModel> } | undefined>)?.[catalogueId]
      ?.models
    if (!models || typeof models !== 'object') continue
    const kept: Record<string, CatalogueEntry> = {}
    for (const [id, model] of Object.entries(models)) {
      const { input, output } = model.cost ?? {}
      const entry: CatalogueEntry = {}
      if (typeof input === 'number' && typeof output === 'number') entry.price = { input, output }
      if (typeof model.description === 'string' && model.description) entry.about = model.description
      const capabilities = capabilitiesOf(model)
      if (capabilities) entry.capabilities = capabilities
      if (entry.price || entry.about || entry.capabilities) kept[id] = entry
    }
    entries[providerId] = kept
  }
  return entries
}

export class ModelCatalogue {
  private cache: Cache

  constructor(
    private file: string,
    private catalogueIds: Record<ProviderId, string>,
  ) {
    this.cache = readJson<Cache>(file, { fetchedAt: 0, entries: {} })
  }

  /** What we know about a model, also matching dated IDs like claude-haiku-4-5-20251001. */
  get(ref: ModelRef): CatalogueEntry {
    const models = this.cache.entries[ref.providerId] ?? {}
    return models[ref.modelId] ?? models[ref.modelId.replace(/-\d{8}$/, '')] ?? {}
  }

  /** Re-downloads at most once a day. Returns whether anything changed. Failures keep the old data. */
  async refresh(): Promise<boolean> {
    if (Date.now() - this.cache.fetchedAt < MAX_AGE) return false
    try {
      const response = await fetch(SOURCE, { signal: AbortSignal.timeout(15_000) })
      if (!response.ok) return false
      this.cache = { fetchedAt: Date.now(), entries: extractEntries(await response.json(), this.catalogueIds) }
      writeJson(this.file, this.cache)
      return true
    } catch {
      return false
    }
  }
}
