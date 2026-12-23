import { afterEach, describe, expect, it, vi } from 'vitest'
import { lmStudio, studioModel } from './lm-studio'

afterEach(() => vi.unstubAllGlobals())

describe('studioModel', () => {
  // As LM Studio 0.4.30 lists them.
  const qwen = {
    type: 'llm',
    publisher: 'qwen',
    key: 'qwen/qwen3-1.7b',
    quantization: { name: '8bit', bits_per_weight: 8 },
    loaded_instances: [{ id: 'qwen/qwen3-1.7b', config: { context_length: 16_384, parallel: 4 } }],
    max_context_length: 40_960,
    capabilities: {
      vision: false,
      trained_for_tool_use: true,
      reasoning: { allowed_options: ['off', 'on'], default: 'on' },
    },
  }

  it('uses the window a loaded model has, and offers Off and Medium for one that thinks', () => {
    expect(studioModel(qwen)).toEqual({
      providerId: 'lm-studio',
      modelId: 'qwen/qwen3-1.7b',
      name: 'qwen/qwen3-1.7b',
      billing: 'local',
      price: { input: 0, output: 0 },
      about: 'qwen · 8bit · loaded',
      limits: { context: 16_384, output: 4096 },
      capabilities: { vision: false, reasoning: true, reasoningLevels: ['none', 'medium'] },
    })
  })

  it('uses the window pockagent will load a model with, and says which read images', () => {
    const gemma = {
      type: 'llm',
      key: 'google/gemma-3-4b',
      loaded_instances: [],
      max_context_length: 131_072,
      capabilities: { vision: true, trained_for_tool_use: false },
    }
    expect(studioModel(gemma)).toMatchObject({
      limits: { context: 32_768, output: 8192 },
      capabilities: { vision: true, reasoning: false },
    })
    expect(studioModel({ key: 'tiny', type: 'llm', max_context_length: 2048 })?.limits).toEqual({
      context: 2048,
      output: 512,
    })
  })

  it('offers no levels for a model that can’t stop thinking, and leaves out embedding models', () => {
    const always = { ...qwen, capabilities: { reasoning: { allowed_options: ['on'] } } }
    expect(studioModel(always)?.capabilities).toEqual({ vision: false, reasoning: true })
    expect(studioModel({ key: 'nomic', type: 'embedding' })).toBeNull()
  })
})

describe('lmStudio.listModels', () => {
  it('falls back to the OpenAI-style list on an LM Studio without its own, with its on-demand window', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('/api/v1/models')
          ? new Response('Not found', { status: 404, statusText: 'Not Found' })
          : Response.json({ data: [{ id: 'llama-4' }, { id: 'text-embedding-nomic' }] }),
      ),
    )
    const listed = await lmStudio.listModels('http://localhost:1234')
    expect(listed.map((m) => [m.modelId, m.limits?.context])).toEqual([['llama-4', 4096]])
  })

  it('lists its embedding models apart (14.8), from either list', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          models: [
            { key: 'qwen/qwen3-1.7b', type: 'llm' },
            { key: 'text-embedding-nomic-embed-text-v1.5', type: 'embedding' },
          ],
        }),
      ),
    )
    expect(await lmStudio.embeddingModels!('http://localhost:1234')).toEqual([
      { modelId: 'text-embedding-nomic-embed-text-v1.5', name: 'text-embedding-nomic-embed-text-v1.5' },
    ])
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('/api/v1/models')
          ? new Response('Not found', { status: 404, statusText: 'Not Found' })
          : Response.json({ data: [{ id: 'llama-4' }, { id: 'text-embedding-nomic' }] }),
      ),
    )
    expect((await lmStudio.embeddingModels!('http://localhost:1234')).map((m) => m.modelId)).toEqual([
      'text-embedding-nomic',
    ])
  })
})
