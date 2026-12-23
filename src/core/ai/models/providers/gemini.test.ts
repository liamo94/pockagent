import { describe, expect, it, vi } from 'vitest'
import { embedTexts } from '../../embeddings'
import { gemini, geminiModels } from './gemini'

const model = (id: string, extra: object = {}) => ({
  name: `models/${id}`,
  supportedGenerationMethods: ['generateContent', 'countTokens'],
  ...extra,
})

describe('geminiModels', () => {
  it('keeps chat models once each, newest version first', () => {
    const models = geminiModels([
      model('gemini-2.5-flash'),
      model('gemini-3.1-pro', { displayName: 'Gemini 3.1 Pro' }),
      model('gemini-2.5-flash-preview-05-20'),
      model('gemini-1.5-flash-001'),
      model('gemini-flash-latest'),
      model('gemini-2.5-flash-image'),
      model('gemini-2.5-flash-preview-tts'),
      model('gemini-embedding-001', { supportedGenerationMethods: ['embedContent'] }),
      model('gemma-3-27b-it'),
      model('gemini-2.0-flash-exp'),
    ])
    expect(models.map((m) => m.modelId)).toEqual(['gemini-3.1-pro', 'gemini-2.5-flash'])
    expect(models[0]!.name).toBe('Gemini 3.1 Pro')
  })

  it('leaves out what 7.8 found in the real list that isn’t for chat, and a preview once it’s released', () => {
    const models = geminiModels([
      model('gemini-4-argon'),
      model('gemini-3.1-flash-lite'),
      model('gemini-3.1-flash-lite-preview'),
      model('gemini-3.1-pro-preview'),
      model('gemini-3.1-pro-preview-customtools'),
      model('gemini-nano-banana-3'),
      model('gemini-omni-1.2-flash'),
      model('gemini-3.5-transcribe'),
    ])
    expect(models.map((m) => m.modelId)).toEqual(['gemini-4-argon', 'gemini-3.1-flash-lite', 'gemini-3.1-pro-preview'])
  })

  it('takes its limits and thinking from the list, for models models.dev doesn’t have yet', () => {
    const [m] = geminiModels([
      model('gemini-3-flash', {
        description: 'Fast.',
        inputTokenLimit: 1_048_576,
        outputTokenLimit: 65_536,
        thinking: true,
      }),
    ])
    expect(m).toMatchObject({
      about: 'Fast.',
      limits: { context: 1_048_576, input: 1_048_576, output: 65_536 },
      capabilities: { vision: true, reasoning: true },
    })
  })
})

describe('Gemini’s web search fees (Review 1)', () => {
  const charged = gemini.webSearch!.charged!

  it('charges Gemini 3 by the query, and one search call can run several', () => {
    expect(charged('gemini-3.8-flash', [{ queries: ['otter facts', 'otter hands'] }], [])).toBe(2)
    expect(charged('gemini-3.8-flash', [{ queries: ['a'] }, {}], [])).toBe(2)
    // Queries only in its metadata.
    expect(charged('gemini-3.8-flash', [], ['a', 'b', 'c'])).toBe(3)
  })

  it('charges older Gemini once for a request that searched, however many queries', () => {
    expect(charged('gemini-2.5-flash', [], ['a', 'b', 'c'])).toBe(1)
    expect(charged('gemini-2.5-flash', [], [])).toBe(0)
  })
})

describe('Gemini’s Search Suggestions (provider terms)', () => {
  const suggestions = gemini.webSearch!.suggestions!

  it('reads Google’s HTML from the grounding metadata, unchanged', () => {
    const html =
      '<style>.chip{}</style><div class="container"><a class="chip" href="https://www.google.com/search?q=otters">otters</a></div>'
    expect(suggestions({ google: { groundingMetadata: { searchEntryPoint: { renderedContent: html } } } })).toBe(html)
  })

  it('has none for a reply that didn’t search', () => {
    expect(suggestions(undefined)).toBeUndefined()
    expect(suggestions({ google: { groundingMetadata: { webSearchQueries: ['otters'] } } })).toBeUndefined()
    expect(
      suggestions({ google: { groundingMetadata: { searchEntryPoint: { renderedContent: ' ' } } } }),
    ).toBeUndefined()
  })
})

describe('gemini.embeddings (14.8)', () => {
  it('asks gemini-embedding-001 for 512 numbers, saying a question is one', async () => {
    const asked: { url: string; body: Record<string, unknown> }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        asked.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown> })
        // One text goes to embedContent, several to batchEmbedContents, each answering its way.
        return Response.json(
          url.includes(':embedContent') ? { embedding: { values: [3, 4] } } : { embeddings: [{ values: [3, 4] }] },
        )
      }),
    )
    const { embeddings } = gemini
    const logged: number[] = []
    const [vector] = await embedTexts(
      {
        choice: {
          ...embeddings!,
          model: embeddings!.model('key'),
          ref: { providerId: 'gemini', modelId: 'gemini-embedding-001' },
          local: false,
        },
        texts: ['how much income did we make'],
        purpose: 'query',
      },
      (e) => logged.push(e.usage.inputTokens),
    )
    vi.unstubAllGlobals()
    expect(asked[0]!.url).toMatch(/gemini-embedding-001:(batchEmbedContents|embedContent)/)
    expect(JSON.stringify(asked[0]!.body)).toContain('"taskType":"RETRIEVAL_QUERY"')
    expect(JSON.stringify(asked[0]!.body)).toContain('"outputDimensionality":512')
    // Scaled to length 1 here: Gemini's aren't, cut to fewer numbers.
    expect([...vector!]).toEqual([0.6000000238418579, 0.800000011920929])
    // It doesn't count embedding tokens, so they're estimated: 27 characters, about 7.
    expect(logged).toEqual([7])
  })
})
