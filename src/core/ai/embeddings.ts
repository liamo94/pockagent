import { createHash } from 'node:crypto'
import type { EmbeddingModelV4, SharedV4ProviderOptions } from '@ai-sdk/provider'
import { embedMany } from 'ai'
import { providerKind } from '@shared/accounts'
import { LOCAL_ONLY } from '@shared/local-only'
import { estimateTextTokens } from '@shared/token-estimate'
import type { ModelPrice, ModelRef } from '@shared/types'
import { describeError } from './errors'
import type { EmbeddingPurpose } from './models/definition'
import { withPrice } from './usage'
import type { LogUsage } from './usage-meter'

/**
 * Embeddings (14.8): text turned into a vector, a list of a few hundred numbers, by a model trained
 * so that texts about the same thing get vectors pointing the same way. "Quarterly revenue rose"
 * and "how much income did we make" share no word, but their vectors sit close, which is what lets
 * a search find passages by meaning rather than by keyword (BM25, context/retrieval.ts).
 *
 * How close two vectors are is the cosine of the angle between them: 1 the same way, 0 unrelated.
 * Every vector here is scaled to length 1 when it arrives, so the cosine is just the sum of the
 * two vectors' numbers multiplied pair by pair (the dot product), the cheapest sum there is.
 *
 * Vectors only compare with vectors from the same model, asked for the same size: each model
 * places meanings its own way. So each is kept under its "space" (`vectorSpace`), and changing the
 * model means embedding again. Embedding the same text with the same model always gives the same
 * vector, so they're kept by a hash of the text (`VectorCache`, storage/embedding-store.ts), and
 * unchanged text is never paid for twice. See docs/concepts/retrieval.md.
 */

/** An embedding model you can use, with what to log its calls under. */
export interface EmbeddingChoice {
  model: EmbeddingModelV4
  ref: ModelRef
  /** What Settings calls it: "text-embedding-3-small". */
  name: string
  /** On this Mac or your network (Ollama, LM Studio): free, and the text never leaves. */
  local: boolean
  price?: ModelPrice
  /** How many numbers to ask for, where the model can give fewer than its own. */
  dimensions?: number
  options?: (purpose: EmbeddingPurpose) => SharedV4ProviderOptions
}

/**
 * Vectors already made, by the space they're in and a hash of the text: what keeps a text from
 * being embedded (and charged) twice. storage/embedding-store.ts keeps them in embeddings.sqlite.
 */
export interface VectorCache {
  get(space: string, hashes: string[]): Map<string, Float32Array>
  put(space: string, vectors: { hash: string; vector: Float32Array }[]): void
}

/**
 * Where a choice's vectors live: its provider (not the key: two OpenAI keys give the same
 * vectors), model and size. Vectors from two spaces never compare.
 */
export const vectorSpace = (choice: Pick<EmbeddingChoice, 'ref' | 'dimensions'>): string =>
  `${providerKind(choice.ref.providerId)}:${choice.ref.modelId}${choice.dimensions ? `@${choice.dimensions}` : ''}`

/**
 * What some open embedding models want in front of a text: they were trained with a passage and the
 * question looking for it written differently, so a question finds its answer rather than other
 * questions. OpenAI's need nothing; Gemini's are told with an option (`taskType`) instead.
 * Matched by name, as Ollama and LM Studio name the same model differently
 * (`nomic-embed-text`, `text-embedding-nomic-embed-text-v1.5`).
 */
const INSTRUCTIONS: { match: RegExp; passage: string; query: string }[] = [
  { match: /nomic-embed/, passage: 'search_document: ', query: 'search_query: ' },
  { match: /embeddinggemma/, passage: 'title: none | text: ', query: 'task: search result | query: ' },
  {
    match: /qwen3-embedding/,
    passage: '',
    query: 'Instruct: Given a question, find the passages that answer it\nQuery: ',
  },
  {
    match: /mxbai-embed|snowflake-arctic-embed|bge-(small|base|large)-en/,
    passage: '',
    query: 'Represent this sentence for searching relevant passages: ',
  },
  { match: /(^|[/-])e5-/, passage: 'passage: ', query: 'query: ' },
]

/** The text as the model is sent it: with what it wants in front, for a passage or a question. */
export function asInput(modelId: string, purpose: EmbeddingPurpose, text: string): string {
  const found = INSTRUCTIONS.find((i) => i.match.test(modelId.toLowerCase()))
  return (found?.[purpose] ?? '') + text
}

/** The key a text's vector is kept under, with its space: a hash of the text as given, before asInput. */
export const textHash = (text: string): string => createHash('sha256').update(text).digest('base64url')

/** How many texts go in one request: about 40,000 tokens of 400-token passages. */
const BATCH = 96

/**
 * The vector of each text, in order, scaled to length 1. Those the cache has come from it; the rest
 * go to the model, a batch at a time (`onProgress` after each), and into the cache. Each batch is
 * logged under `chatId` as an embedding call, with its price: what a provider's embeddings cost
 * shows in Usage and counts towards spending limits.
 *
 * Throws a sentence to show: why the model couldn't, or that it was stopped.
 */
export async function embedTexts(
  input: {
    choice: EmbeddingChoice
    texts: string[]
    purpose: EmbeddingPurpose
    /** The chat it's for, or '' for none. */
    chatId?: string
    cache?: VectorCache
    signal?: AbortSignal
    onProgress?: (done: number, total: number) => void
  },
  log: LogUsage,
  now: () => number = Date.now,
): Promise<Float32Array[]> {
  const { choice, purpose, cache, signal } = input
  // Kept by the text as given, and the purpose: the words in front (asInput) are the same for every
  // text of a space and purpose, so they needn't be in the hash, and a passage's hash is the same
  // whatever model embeds it (knowledge folders keep it with the passage).
  const space = `${vectorSpace(choice)}${purpose === 'query' ? '?' : ''}`
  const hashes = input.texts.map(textHash)
  const known = cache?.get(space, [...new Set(hashes)]) ?? new Map<string, Float32Array>()
  // Each text the cache doesn't have, once, however often it comes, as the model is sent it.
  const missing = new Map<string, string>()
  input.texts.forEach((text, i) => {
    if (!known.has(hashes[i]!)) missing.set(hashes[i]!, asInput(choice.ref.modelId, purpose, text))
  })
  const todo = [...missing]
  for (let at = 0; at < todo.length; at += BATCH) {
    const batch = todo.slice(at, at + BATCH)
    const values = batch.map(([, text]) => text)
    let result: Awaited<ReturnType<typeof embedMany>>
    try {
      result = await embedMany({
        model: choice.model,
        values,
        ...(choice.dimensions && { dimensions: choice.dimensions }),
        ...(choice.options && { providerOptions: choice.options(purpose) }),
        ...(signal && { abortSignal: signal }),
        // One request at a time: a model on this Mac does one anyway, and a provider's rate limit
        // is easier on requests that come in turn.
        maxParallelCalls: 1,
      })
    } catch (error) {
      if (signal?.aborted) throw new Error('Stopped.', { cause: error })
      throw new Error(`${choice.name} couldn’t embed the text. ${describeError(error)}`, { cause: error })
    }
    // Some providers don't count embedding tokens (Gemini's batch call): estimated from the text then.
    const tokens = result.usage.tokens || values.reduce((sum, text) => sum + estimateTextTokens(text), 0)
    log({
      at: now(),
      chatId: input.chatId ?? '',
      kind: 'embedding',
      model: choice.ref,
      usage: withPrice({ inputTokens: tokens, outputTokens: 0 }, choice.price),
    })
    const made = batch.map(([hash], i) => ({ hash, vector: normalised(result.embeddings[i]!) }))
    for (const { hash, vector } of made) known.set(hash, vector)
    cache?.put(space, made)
    input.onProgress?.(Math.min(at + BATCH, todo.length), todo.length)
  }
  return hashes.map((hash) => known.get(hash)!)
}

/**
 * The vector scaled to length 1, as 32-bit numbers (half the room of JavaScript's 64, and more
 * precision than an embedding has). OpenAI's come that way already; Gemini's cut to fewer numbers
 * and most open models' don't.
 */
export function normalised(vector: ArrayLike<number>): Float32Array {
  let sum = 0
  for (let i = 0; i < vector.length; i++) sum += vector[i]! * vector[i]!
  const length = Math.sqrt(sum) || 1
  const out = new Float32Array(vector.length)
  for (let i = 0; i < vector.length; i++) out[i] = vector[i]! / length
  return out
}

/**
 * How alike two vectors of length 1 are: the cosine of the angle between them, from 1 (the same
 * way) through 0 (unrelated). With both at length 1 that's the dot product.
 */
export function similarity(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) throw new Error('Vectors from different models can’t be compared.')
  let dot = 0
  for (let i = 0; i < a.length; i++) dot += a[i]! * b[i]!
  return dot
}

/**
 * The `top` items closest to `query`, closest first: every item compared in turn. At a few thousand
 * passages that takes a few milliseconds, so no vector index is needed (DECISIONS, 14.8).
 */
export function nearest<T extends { vector: Float32Array }>(
  query: Float32Array,
  items: T[],
  top: number,
): { item: T; score: number }[] {
  return items
    .map((item) => ({ item, score: similarity(query, item.vector) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, top)
}

/** A vector as the bytes kept in the database: its 32-bit numbers, 4 bytes each. */
export const vectorBytes = (vector: Float32Array): Buffer =>
  Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength)

/** A vector back from its bytes, copied so it starts where a Float32Array must. */
export const vectorFrom = (bytes: Uint8Array): Float32Array =>
  new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))

/**
 * How alike two texts are, for Settings' Try it: each embedded as a passage, from the cache when
 * it has them, and compared.
 */
export async function compareTexts(
  input: { choice: EmbeddingChoice; a: string; b: string; cache?: VectorCache },
  log: LogUsage,
): Promise<{ similarity: number; dimensions: number }> {
  const [a, b] = await embedTexts(
    { choice: input.choice, texts: [input.a, input.b], purpose: 'passage', ...(input.cache && { cache: input.cache }) },
    log,
  )
  return { similarity: similarity(a!, b!), dimensions: a!.length }
}

/**
 * Why there's no embedding model to use, as a sentence: the one you picked can't be reached (it's
 * never swapped for another), local-only mode leaves only the Mac's, or there's none at all.
 */
export function noEmbedderWhy(
  picked: ModelRef | null,
  localOnly: boolean,
  providerName: (id: string) => string,
): string {
  if (picked) {
    return `${picked.modelId} can’t be reached: ${localOnly ? `${LOCAL_ONLY}, so only a model on this Mac can embed.` : `is ${providerName(picked.providerId)} running and connected?`}`
  }
  return localOnly
    ? `${LOCAL_ONLY}: pull an embedding model in Ollama or LM Studio.`
    : 'No embedding model: add an OpenAI or Gemini key, or pull one in Ollama or LM Studio.'
}
