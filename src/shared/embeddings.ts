import type { ModelPrice, ModelRef } from './types'

/** An embedding model you can pick (14.8), for Settings → Tools. */
export interface Embedder {
  ref: ModelRef
  /** The model's: "text-embedding-3-small". */
  name: string
  /** The provider's, a key's included: "OpenAI · Work". */
  provider: string
  /** On this Mac or your network: free, and nothing leaves. */
  local: boolean
  price?: ModelPrice
}

/** How alike two texts are to an embedding model, for Try it. */
export interface Comparison {
  /** The cosine of the angle between their vectors: 1 is the same way, 0 unrelated. */
  similarity: number
  /** How many numbers each vector has. */
  dimensions: number
  /** The model's name. */
  model: string
}

/** A page of text is about 500 tokens, so a thousand pages are half a million. */
const THOUSAND_PAGES = 0.5

/**
 * What an embedding model costs, for Settings: "free, on this Mac" or "$0.02 per million tokens,
 * about 1¢ for a thousand pages".
 */
export function embeddingCost(embedder: Pick<Embedder, 'local' | 'price'>): string {
  if (embedder.local) return 'free, on this Mac'
  if (!embedder.price) return 'free'
  const cents = Math.max(1, Math.round(embedder.price.input * THOUSAND_PAGES * 100))
  const perMillion = embedder.price.input.toLocaleString('en-US', { maximumFractionDigits: 4 })
  return `$${perMillion} per million tokens, about ${cents}¢ for a thousand pages`
}

/** The model's label in Settings' menu: "text-embedding-3-small · OpenAI". */
export const embedderLabel = (embedder: Pick<Embedder, 'name' | 'provider'>): string =>
  `${embedder.name} · ${embedder.provider}`
