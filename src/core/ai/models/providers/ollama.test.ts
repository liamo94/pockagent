import type { LanguageModelV4CallOptions, LanguageModelV4Prompt } from '@ai-sdk/provider'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { describeError } from '../../errors'
import { ollama, ollamaEmbedder, ollamaLimits, ollamaModel, ollamaParams, OLLAMA_WINDOW } from './ollama'

afterEach(() => vi.unstubAllGlobals())

describe('ollamaModel', () => {
  const tag = { name: 'qwen3:8b', details: { parameter_size: '8.2B', quantization_level: 'Q4_K_M' } }

  it('lists a chat model with what it can do, and a window it can be asked for', () => {
    const shown = {
      capabilities: ['completion', 'tools', 'thinking'],
      model_info: { 'general.architecture': 'qwen3', 'qwen3.context_length': 40_960 },
    }
    expect(ollamaModel(tag, shown)).toEqual({
      providerId: 'ollama',
      modelId: 'qwen3:8b',
      name: 'qwen3:8b',
      billing: 'local',
      price: { input: 0, output: 0 },
      about: '8.2B · Q4_K_M',
      limits: { context: OLLAMA_WINDOW, output: 8192 },
      capabilities: { vision: false, tools: true, reasoning: true, reasoningLevels: ['none', 'medium'] },
    })
  })

  it('names `:latest` without it, and leaves out embedding models', () => {
    expect(ollamaModel({ name: 'llama3.2:latest' }, null)?.name).toBe('llama3.2')
    expect(ollamaModel({ name: 'nomic-embed-text:latest' }, { capabilities: ['embedding'] })).toBeNull()
  })
})

describe('ollamaLimits', () => {
  it('asks for the model’s own window, up to 32K, keeping a quarter for the reply', () => {
    expect(ollamaLimits(8192)).toEqual({ context: 8192, output: 2048 })
    expect(ollamaLimits(131_072)).toEqual({ context: 32_768, output: 8192 })
    expect(ollamaLimits(undefined)).toEqual({ context: 32_768, output: 8192 })
  })
})

describe('ollamaParams', () => {
  const params = (reasoning?: LanguageModelV4CallOptions['reasoning']) =>
    ({ prompt: [], ...(reasoning ? { reasoning } : {}) }) as LanguageModelV4CallOptions
  const thinker = {
    providerId: 'ollama',
    modelId: 'qwen3',
    name: 'qwen3',
    limits: { context: 16_384, output: 4096 },
    capabilities: { reasoning: true },
  }

  it('asks for the model’s window and the reply’s share of it, and keeps a thinking model thinking by default', () => {
    expect(ollamaParams(params(), thinker).providerOptions).toEqual({
      ollama: { think: true, options: { num_ctx: 16_384, num_predict: 4096 } },
    })
  })

  it('leaves thinking to the level you picked', () => {
    expect(ollamaParams(params('none'), thinker).providerOptions?.ollama).toEqual({
      options: { num_ctx: 16_384, num_predict: 4096 },
    })
    expect(ollamaParams(params(), undefined).providerOptions?.ollama).toEqual({ options: { num_ctx: OLLAMA_WINDOW } })
  })

  it('asks for the longest reply the call says, since Ollama ignores max_output_tokens', () => {
    const title = { ...params('none'), maxOutputTokens: 30 }
    expect(ollamaParams(title, thinker).providerOptions?.ollama).toEqual({
      options: { num_ctx: 16_384, num_predict: 30 },
    })
  })

  it('sends an image’s bytes as base64, which the provider can pass on', () => {
    const image = {
      type: 'file' as const,
      mediaType: 'image/png',
      data: { type: 'data' as const, data: new Uint8Array([1, 2, 3]) },
    }
    const prompt: LanguageModelV4Prompt = [{ role: 'user', content: [{ type: 'text', text: 'What’s this?' }, image] }]
    expect(ollamaParams({ prompt }, undefined).prompt[0]).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: 'What’s this?' },
        { ...image, data: { type: 'data', data: 'AQID' } },
      ],
    })
  })
})

describe('ollama.listModels', () => {
  it('lists pulled models newest first, from /api/tags and each one’s /api/show', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/api/tags'))
          return Response.json({
            models: [
              { name: 'old:latest', modified_at: '2026-01-01T00:00:00Z' },
              { name: 'new:latest', modified_at: '2026-06-01T00:00:00Z' },
              { name: 'embed:latest', modified_at: '2026-07-01T00:00:00Z' },
            ],
          })
        const { model } = JSON.parse(String(init?.body)) as { model: string }
        return Response.json({ capabilities: model.startsWith('embed') ? ['embedding'] : ['completion'] })
      }),
    )
    expect((await ollama.listModels('http://localhost:11434')).map((m) => m.modelId)).toEqual([
      'new:latest',
      'old:latest',
    ])
  })

  it('lists the embedding models apart (14.8), and embeds through /v1/embeddings', async () => {
    const asked: { url: string; body: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/api/tags'))
          return Response.json({ models: [{ name: 'qwen3:8b' }, { name: 'nomic-embed-text:latest' }] })
        const body = JSON.parse(String(init?.body)) as { model?: string; input?: string[] }
        asked.push({ url, body })
        if (url.endsWith('/api/show'))
          return Response.json({ capabilities: body.model!.startsWith('nomic') ? ['embedding'] : ['completion'] })
        return Response.json({ data: body.input!.map(() => ({ embedding: [0.1, 0.2] })), usage: { prompt_tokens: 7 } })
      }),
    )
    expect(await ollama.embeddingModels!('http://localhost:11434')).toEqual([
      { modelId: 'nomic-embed-text:latest', name: 'nomic-embed-text' },
    ])
    const model = ollama.embeddingModel!('http://localhost:11434', 'nomic-embed-text:latest')
    const result = await model.doEmbed({ values: ['a', 'b'] })
    expect(result.embeddings).toEqual([
      [0.1, 0.2],
      [0.1, 0.2],
    ])
    expect(result.usage).toEqual({ tokens: 7 })
    expect(asked.at(-1)).toMatchObject({
      url: 'http://localhost:11434/v1/embeddings',
      body: { model: 'nomic-embed-text:latest', input: ['a', 'b'] },
    })
  })

  it('judges an embedding model by its name on an Ollama too old to say', () => {
    expect(ollamaEmbedder({ name: 'mxbai-embed-large:latest' }, null)?.name).toBe('mxbai-embed-large')
    expect(ollamaEmbedder({ name: 'llama3.2' }, null)).toBeNull()
    expect(ollamaEmbedder({ name: 'odd' }, { capabilities: ['embedding'] })?.modelId).toBe('odd')
  })

  it('says Ollama isn’t running when nothing answers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED 127.0.0.1:11434') })
      }),
    )
    const error = await ollama.listModels('http://localhost:11434').catch((e: unknown) => e)
    expect(describeError(error)).toBe('Ollama isn’t running. Open it, then try again.')
  })
})
