import { providerKind } from '@shared/accounts'
import type { ModelCapabilities, ModelLimits, ModelPrice, ModelRef, PriceTier, ProviderId } from '@shared/types'
import { readJson, writeJson } from '../../lib/json-file'

/**
 * Rough prices, one-line descriptions, capabilities and context limits from models.dev, a community-maintained
 * catalogue. Providers' own model lists don't include these, so this is the best free source.
 * A guide, not a bill.
 */
const SOURCE = 'https://models.dev/api.json'
const MAX_AGE = 24 * 60 * 60 * 1000
/** Bump when entries gain a field, so a cache saved before it is fetched again straight away. */
const CACHE_VERSION = 5

export interface CatalogueEntry {
  price?: ModelPrice
  about?: string
  capabilities?: ModelCapabilities
  limits?: ModelLimits
}

type Entries = Partial<Record<ProviderId, Record<string, CatalogueEntry>>>

interface Cache {
  version?: number
  fetchedAt: number
  entries: Entries
}

/** A price as models.dev writes it, in USD a million tokens. */
interface RawPrice {
  input?: unknown
  output?: unknown
  cache_read?: unknown
  cache_write?: unknown
}

interface RawModel {
  description?: unknown
  cost?: RawPrice & {
    /** Higher prices for a long prompt: `tier` says from where (`{ type: 'context', size }`). */
    tiers?: unknown
    /** The older way to write one tier, past 200K. Newer entries have `tiers` as well. */
    context_over_200k?: unknown
  }
  reasoning?: unknown
  tool_call?: unknown
  modalities?: { input?: unknown }
  limit?: { context?: unknown; input?: unknown; output?: unknown }
}

const positive = (value: unknown): value is number => typeof value === 'number' && value > 0

function limitsOf(model: RawModel): ModelLimits | undefined {
  const { context, input, output } = model.limit ?? {}
  // Image and audio models list a context of 0.
  if (!positive(context)) return undefined
  return { context, ...(positive(input) ? { input } : {}), ...(positive(output) ? { output } : {}) }
}

function pricesOf(raw: RawPrice | undefined): Omit<ModelPrice, 'tiers'> | undefined {
  const { input, output, cache_read: cacheRead, cache_write: cacheWrite } = raw ?? {}
  if (typeof input !== 'number' || typeof output !== 'number') return undefined
  return {
    input,
    output,
    ...(typeof cacheRead === 'number' ? { cacheRead } : {}),
    ...(typeof cacheWrite === 'number' ? { cacheWrite } : {}),
  }
}

/** A long prompt's prices (7.23), from `tiers`, or the older `context_over_200k`, smallest first. */
function tiersOf(cost: NonNullable<RawModel['cost']>): PriceTier[] {
  const tiers: PriceTier[] = []
  if (Array.isArray(cost.tiers)) {
    for (const raw of cost.tiers as (RawPrice & { tier?: { type?: unknown; size?: unknown } })[]) {
      const price = pricesOf(raw)
      if (price && raw.tier?.type === 'context' && positive(raw.tier.size))
        tiers.push({ above: raw.tier.size, ...price })
    }
  } else {
    const price = pricesOf(cost.context_over_200k as RawPrice | undefined)
    if (price) tiers.push({ above: 200_000, ...price })
  }
  return tiers.sort((a, b) => a.above - b.above)
}

function priceOf(model: RawModel): ModelPrice | undefined {
  const price = pricesOf(model.cost)
  if (!price) return undefined
  const tiers = tiersOf(model.cost!)
  return tiers.length > 0 ? { ...price, tiers } : price
}

function capabilitiesOf(model: RawModel): ModelCapabilities | undefined {
  const found: ModelCapabilities = {}
  if (typeof model.reasoning === 'boolean') found.reasoning = model.reasoning
  if (typeof model.tool_call === 'boolean') found.tools = model.tool_call
  if (Array.isArray(model.modalities?.input)) {
    found.vision = model.modalities.input.includes('image')
    found.pdf = model.modalities.input.includes('pdf')
  }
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
    // Kept empty, so a provider models.dev doesn't have isn't fetched again at every launch.
    entries[providerId] = {}
    if (!models || typeof models !== 'object') continue
    const kept: Record<string, CatalogueEntry> = {}
    for (const [id, model] of Object.entries(models)) {
      const entry: CatalogueEntry = {}
      const price = priceOf(model)
      if (price) entry.price = price
      if (typeof model.description === 'string' && model.description) entry.about = model.description
      const capabilities = capabilitiesOf(model)
      if (capabilities) entry.capabilities = capabilities
      const limits = limitsOf(model)
      if (limits) entry.limits = limits
      if (Object.keys(entry).length > 0) kept[id] = entry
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
    const saved = readJson<Cache>(file, { fetchedAt: 0, entries: {} })
    // An older cache is missing fields, or a provider added since: use it until the fresh one
    // arrives, but fetch now.
    const current = saved.version === CACHE_VERSION && Object.keys(catalogueIds).every((id) => id in saved.entries)
    this.cache = current ? saved : { ...saved, fetchedAt: 0 }
  }

  /** What we know about a model, also matching dated IDs like claude-haiku-4-5-20251001. */
  get(ref: ModelRef): CatalogueEntry {
    // A second key's models are its provider's (8.16a).
    const models = this.cache.entries[providerKind(ref.providerId)] ?? {}
    return models[ref.modelId] ?? models[ref.modelId.replace(/-\d{8}$/, '')] ?? {}
  }

  /** Re-downloads at most once a day. Returns whether anything changed. Failures keep the old data. */
  async refresh(): Promise<boolean> {
    if (Date.now() - this.cache.fetchedAt < MAX_AGE) return false
    try {
      const response = await fetch(SOURCE, { signal: AbortSignal.timeout(15_000) })
      if (!response.ok) return false
      this.cache = {
        version: CACHE_VERSION,
        fetchedAt: Date.now(),
        entries: extractEntries(await response.json(), this.catalogueIds),
      }
      writeJson(this.file, this.cache)
      return true
    } catch {
      return false
    }
  }
}
