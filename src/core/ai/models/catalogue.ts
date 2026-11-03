import type { ModelPrice, ModelRef, ProviderId } from '@shared/types'
import { readJson, writeJson } from '../../lib/json-file'

/**
 * Rough prices and one-line descriptions from models.dev, a community-maintained catalogue.
 * Neither provider's API returns these, so this is the best free source. A guide, not a bill.
 */
const SOURCE = 'https://models.dev/api.json'
const MAX_AGE = 24 * 60 * 60 * 1000

export interface CatalogueEntry {
  price?: ModelPrice
  about?: string
}

type Entries = Partial<Record<ProviderId, Record<string, CatalogueEntry>>>

interface Cache {
  fetchedAt: number
  entries: Entries
}

interface RawModel {
  description?: unknown
  cost?: { input?: unknown; output?: unknown }
}

/** Keeps just what we show (price, description) for our providers from the full models.dev file. */
export function extractEntries(catalogue: unknown): Entries {
  const entries: Entries = {}
  for (const providerId of ['anthropic', 'openai'] as const) {
    const models = (catalogue as Record<string, { models?: Record<string, RawModel> } | undefined>)?.[providerId]
      ?.models
    if (!models) continue
    const kept: Record<string, CatalogueEntry> = {}
    for (const [id, model] of Object.entries(models)) {
      const { input, output } = model.cost ?? {}
      const entry: CatalogueEntry = {}
      if (typeof input === 'number' && typeof output === 'number') entry.price = { input, output }
      if (typeof model.description === 'string' && model.description) entry.about = model.description
      if (entry.price || entry.about) kept[id] = entry
    }
    entries[providerId] = kept
  }
  return entries
}

export class ModelCatalogue {
  private cache: Cache

  constructor(private file: string) {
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
      this.cache = { fetchedAt: Date.now(), entries: extractEntries(await response.json()) }
      writeJson(this.file, this.cache)
      return true
    } catch {
      return false
    }
  }
}
