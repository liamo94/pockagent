import { MockEmbeddingModelV4 } from 'ai/test'
import { describe, expect, it } from 'vitest'
import type { UsageEntry } from '@shared/types'
import {
  asInput,
  compareTexts,
  embedTexts,
  nearest,
  normalised,
  similarity,
  vectorBytes,
  vectorFrom,
  vectorSpace,
  type EmbeddingChoice,
  type VectorCache,
} from './embeddings'
import { MockEmbeddingModel } from './models/mock-model'

/** A model that counts what it was sent and gives each text a vector from its length. */
function counting(tokens = 0) {
  const sent: string[][] = []
  const options: unknown[] = []
  const model = new MockEmbeddingModelV4({
    maxEmbeddingsPerCall: 1000,
    doEmbed: async ({ values, providerOptions, dimensions }) => {
      sent.push(values)
      options.push({ providerOptions, dimensions })
      return { embeddings: values.map((v) => [v.length, 1, 0]), usage: { tokens }, warnings: [] }
    },
  })
  return { model, sent, options }
}

const choice = (model: EmbeddingChoice['model'], extra: Partial<EmbeddingChoice> = {}): EmbeddingChoice => ({
  model,
  ref: { providerId: 'openai', modelId: 'text-embedding-3-small' },
  name: 'text-embedding-3-small',
  local: false,
  price: { input: 0.02, output: 0 },
  dimensions: 512,
  ...extra,
})

function memoryCache(): VectorCache & { kept: Map<string, Float32Array> } {
  const kept = new Map<string, Float32Array>()
  return {
    kept,
    get: (space, hashes) =>
      new Map(hashes.filter((h) => kept.has(`${space}|${h}`)).map((h) => [h, kept.get(`${space}|${h}`)!])),
    put: (space, vectors) => vectors.forEach(({ hash, vector }) => kept.set(`${space}|${hash}`, vector)),
  }
}

describe('vectors', () => {
  it('scales a vector to length 1, so the cosine is the dot product', () => {
    const v = normalised([3, 4])
    expect([...v]).toEqual([0.6000000238418579, 0.800000011920929])
    expect(similarity(v, v)).toBeCloseTo(1)
    expect(similarity(normalised([1, 0]), normalised([0, 1]))).toBe(0)
    expect(similarity(normalised([1, 1]), normalised([-1, -1]))).toBeCloseTo(-1)
    // Nothing to scale: left as zeros rather than divided by nothing.
    expect([...normalised([0, 0])]).toEqual([0, 0])
  })

  it('refuses to compare vectors from different models', () => {
    expect(() => similarity(new Float32Array(3), new Float32Array(4))).toThrow('different models')
  })

  it('finds the closest, closest first', () => {
    const items = [
      { id: 'east', vector: normalised([1, 0]) },
      { id: 'north', vector: normalised([0, 1]) },
      { id: 'north-east', vector: normalised([1, 1]) },
    ]
    expect(nearest(normalised([0.2, 1]), items, 2).map((n) => n.item.id)).toEqual(['north', 'north-east'])
  })

  it('keeps a vector as its bytes and reads it back', () => {
    const v = normalised([1, 2, 3])
    const bytes = vectorBytes(v)
    expect(bytes.length).toBe(12)
    // From an odd place in a bigger buffer, as SQLite can hand it back.
    const odd = Buffer.concat([Buffer.from([9]), bytes]).subarray(1)
    expect([...vectorFrom(odd)]).toEqual([...v])
  })

  it('keeps each model and size apart, but not each key', () => {
    expect(vectorSpace({ ref: { providerId: 'openai', modelId: 'text-embedding-3-small' }, dimensions: 512 })).toBe(
      'openai:text-embedding-3-small@512',
    )
    expect(
      vectorSpace({ ref: { providerId: 'openai~work', modelId: 'text-embedding-3-small' }, dimensions: 512 }),
    ).toBe('openai:text-embedding-3-small@512')
    expect(vectorSpace({ ref: { providerId: 'ollama', modelId: 'nomic-embed-text:latest' } })).toBe(
      'ollama:nomic-embed-text:latest',
    )
  })
})

describe('asInput', () => {
  it('writes a passage and a question as the model was trained to see them', () => {
    expect(asInput('nomic-embed-text:latest', 'passage', 'Revenue rose')).toBe('search_document: Revenue rose')
    expect(asInput('text-embedding-nomic-embed-text-v1.5', 'query', 'income?')).toBe('search_query: income?')
    expect(asInput('embeddinggemma:300m', 'query', 'income?')).toBe('task: search result | query: income?')
    expect(asInput('mxbai-embed-large', 'passage', 'Revenue rose')).toBe('Revenue rose')
    expect(asInput('mxbai-embed-large', 'query', 'income?')).toMatch(/^Represent this sentence/)
    expect(asInput('multilingual-e5-large', 'query', 'income?')).toBe('query: income?')
    // OpenAI's and Gemini's need nothing in the text.
    expect(asInput('text-embedding-3-small', 'query', 'income?')).toBe('income?')
  })
})

describe('embedTexts', () => {
  it('embeds each text once, logs its price, and keeps it for next time', async () => {
    const { model, sent, options } = counting(30)
    const logged: UsageEntry[] = []
    const cache = memoryCache()
    const texts = ['alpha', 'beta', 'alpha']
    const vectors = await embedTexts({ choice: choice(model), texts, purpose: 'passage', chatId: 'c', cache }, (e) =>
      logged.push(e),
    )
    expect(sent).toEqual([['alpha', 'beta']])
    expect(options).toEqual([{ providerOptions: undefined, dimensions: 512 }])
    expect(vectors).toHaveLength(3)
    expect(vectors[0]).toEqual(vectors[2])
    expect(similarity(vectors[0]!, vectors[0]!)).toBeCloseTo(1)
    expect(logged).toEqual([
      {
        at: expect.any(Number),
        chatId: 'c',
        kind: 'embedding',
        model: { providerId: 'openai', modelId: 'text-embedding-3-small' },
        usage: { inputTokens: 30, outputTokens: 0, price: { input: 0.02, output: 0 } },
      },
    ])
    // Again, and from the cache: no request, nothing charged.
    const again = await embedTexts({ choice: choice(model), texts: ['beta'], purpose: 'passage', cache }, (e) =>
      logged.push(e),
    )
    expect(sent).toHaveLength(1)
    expect(logged).toHaveLength(1)
    expect(again[0]).toEqual(vectors[1])
    // Another model's space starts empty.
    await embedTexts(
      { choice: choice(model, { dimensions: 256 }), texts: ['beta'], purpose: 'passage', cache },
      () => {},
    )
    expect(sent).toHaveLength(2)
  })

  it('sends a model what it wants in front, and Gemini its task', async () => {
    const { model, sent, options } = counting()
    const gemini = choice(model, {
      ref: { providerId: 'gemini', modelId: 'gemini-embedding-001' },
      options: (purpose) => ({ google: { taskType: purpose === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT' } }),
    })
    await embedTexts({ choice: gemini, texts: ['income?'], purpose: 'query' }, () => {})
    expect(options[0]).toMatchObject({ providerOptions: { google: { taskType: 'RETRIEVAL_QUERY' } } })
    const nomic = choice(model, { ref: { providerId: 'ollama', modelId: 'nomic-embed-text' }, local: true })
    await embedTexts({ choice: nomic, texts: ['income?'], purpose: 'query' }, () => {})
    expect(sent[1]).toEqual(['search_query: income?'])
  })

  it('estimates the tokens a provider didn’t count, and goes a batch at a time', async () => {
    const { model, sent } = counting(0)
    const logged: UsageEntry[] = []
    const progress: number[] = []
    const texts = Array.from({ length: 200 }, (_, i) => `passage number ${i} `.padEnd(40, '.'))
    await embedTexts(
      { choice: choice(model), texts, purpose: 'passage', onProgress: (done) => progress.push(done) },
      (e) => logged.push(e),
    )
    expect(sent.map((batch) => batch.length)).toEqual([96, 96, 8])
    expect(progress).toEqual([96, 192, 200])
    expect(logged.map((e) => e.usage.inputTokens)).toEqual([960, 960, 80])
  })

  it('says which model couldn’t, or that it was stopped', async () => {
    const mock = choice(new MockEmbeddingModel(), { name: 'Mock Embed' })
    await expect(embedTexts({ choice: mock, texts: ['this will fail'], purpose: 'passage' }, () => {})).rejects.toThrow(
      /^Mock Embed couldn’t embed the text\./,
    )
    const stop = new AbortController()
    stop.abort()
    await expect(
      embedTexts({ choice: mock, texts: ['hello'], purpose: 'passage', signal: stop.signal }, () => {}),
    ).rejects.toThrow('Stopped.')
  })
})

describe('Mock’s embeddings', () => {
  it('finds texts close when they share words, and not otherwise', async () => {
    const mock = choice(new MockEmbeddingModel(), { price: undefined, dimensions: undefined })
    const same = await compareTexts({ choice: mock, a: 'The invoices are late', b: 'late invoice' }, () => {})
    const apart = await compareTexts({ choice: mock, a: 'The invoices are late', b: 'a sunny garden' }, () => {})
    expect(same.dimensions).toBe(64)
    expect(same.similarity).toBeGreaterThan(0.5)
    expect(apart.similarity).toBeLessThan(0.3)
  })
})
