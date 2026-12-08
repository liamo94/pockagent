import { afterEach, describe, expect, it, vi } from 'vitest'
import { lmStudio, studioModel } from './lm-studio'

afterEach(() => vi.unstubAllGlobals())

describe('studioModel', () => {
  it('uses the window a loaded model has, or the one LM Studio will load it with', () => {
    expect(
      studioModel({
        id: 'qwen3-8b',
        type: 'vlm',
        state: 'loaded',
        max_context_length: 40_960,
        loaded_context_length: 16_384,
      }),
    ).toEqual({
      providerId: 'lm-studio',
      modelId: 'qwen3-8b',
      name: 'qwen3-8b',
      billing: 'local',
      price: { input: 0, output: 0 },
      about: 'loaded',
      limits: { context: 16_384, output: 4096 },
      capabilities: { vision: true },
    })
    expect(studioModel({ id: 'tiny', type: 'llm', max_context_length: 2048 })?.limits).toEqual({
      context: 2048,
      output: 512,
    })
    expect(studioModel({ id: 'nomic', type: 'embeddings' })).toBeNull()
  })
})

describe('lmStudio.listModels', () => {
  it('falls back to the OpenAI-style list on an LM Studio without its own', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('/api/v0/models')
          ? new Response('Not found', { status: 404, statusText: 'Not Found' })
          : Response.json({ data: [{ id: 'llama-4' }, { id: 'text-embedding-nomic' }] }),
      ),
    )
    expect((await lmStudio.listModels('http://localhost:1234')).map((m) => m.modelId)).toEqual(['llama-4'])
  })
})
