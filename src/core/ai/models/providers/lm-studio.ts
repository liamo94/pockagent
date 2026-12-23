import { homedir } from 'node:os'
import { join } from 'node:path'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import type { LanguageModelV4 } from '@ai-sdk/provider'
import { APICallError, wrapLanguageModel } from 'ai'
import type { ModelInfo, ProviderLogo } from '@shared/types'
import type { LocalEmbeddingModel, LocalProvider } from '../definition'
import { getJson } from './http'
import { StudioLoads, windowFor } from './lm-studio-loads'
import { embeddingSayingWhenNotRunning, FREE, reach, sayingWhenNotRunning } from './local'

/**
 * LM Studio's app icon in colour, from its own brand files (lmstudio.ai/brand, 13.8), which ask for
 * the colour, monochrome or outline version, unchanged. `{id}` is filled in where it's drawn.
 */
const LOGO: ProviderLogo = {
  brand: {
    viewBox: '0 0 512 512',
    light:
      '<path d="M0 179.2C0 116.474 0 85.1112 12.2073 61.1531C22.9451 40.0789 40.0789 22.9451 61.1531 12.2073C85.1112 0 116.474 0 179.2 0H332.8C395.526 0 426.889 0 450.847 12.2073C471.921 22.9451 489.055 40.0789 499.793 61.1531C512 85.1112 512 116.474 512 179.2V332.8C512 395.526 512 426.889 499.793 450.847C489.055 471.921 471.921 489.055 450.847 499.793C426.889 512 395.526 512 332.8 512H179.2C116.474 512 85.1112 512 61.1531 499.793C40.0789 489.055 22.9451 471.921 12.2073 450.847C0 426.889 0 395.526 0 332.8V179.2Z" fill="url(#{id}-tile)"/><rect opacity="0.25" x="128" y="84" width="224" height="44" rx="22" fill="white"/><rect x="64" y="84" width="224" height="44" rx="22" fill="white"/><rect opacity="0.25" x="224" y="144" width="224" height="44" rx="22" fill="white"/><rect x="160" y="144" width="224" height="44" rx="22" fill="white"/><rect opacity="0.25" x="168" y="204" width="224" height="44" rx="22" fill="white"/><rect x="104" y="204" width="224" height="44" rx="22" fill="white"/><rect opacity="0.25" x="112" y="264" width="224" height="44" rx="22" fill="white"/><rect x="48" y="264" width="224" height="44" rx="22" fill="white"/><rect opacity="0.25" x="176" y="324" width="224" height="44" rx="22" fill="white"/><rect x="112" y="324" width="224" height="44" rx="22" fill="white"/><rect opacity="0.25" x="304" y="384" width="152" height="44" rx="22" fill="white"/><rect x="240" y="384" width="152" height="44" rx="22" fill="white"/><defs><linearGradient id="{id}-tile" x1="-219.792" y1="229.426" x2="239.06" y2="702.601" gradientUnits="userSpaceOnUse"><stop stop-color="#6E7EF3"/><stop offset="1" stop-color="#4F13BE"/></linearGradient></defs>',
  },
}

/** What LM Studio's own API (`/api/v1/models`, from 0.4) says about each model you've downloaded. */
interface StudioModel {
  /** `qwen/qwen3-1.7b` */
  key: string
  /** `llm` or `embedding` */
  type?: string
  publisher?: string
  quantization?: { name?: string }
  max_context_length?: number
  /** Each copy loaded now, with the window it was loaded with. */
  loaded_instances?: { id: string; config?: { context_length?: number } }[]
  capabilities?: {
    vision?: boolean
    /** A model that thinks: `off` and `on`, or only `on`. */
    reasoning?: { allowed_options?: string[] }
  }
}

/**
 * The window LM Studio loads a model with when a request asks for one that isn't loaded, unless
 * its settings say otherwise: 4K before 0.4, 8K since. Before 0.4 pockagent can't load it itself.
 */
export const ON_DEMAND_WINDOW = 4096

/**
 * A downloaded model as pockagent lists it. The window is the limit: the one it's loaded with, or
 * the one pockagent will load it with (lm-studio-loads.ts), or, on an LM Studio before 0.4, the
 * one it loads with on demand. A model that can stop thinking offers Off and Medium (on), as
 * Ollama's do.
 */
export function studioModel(m: StudioModel, unloaded = windowFor(m)): ModelInfo | null {
  if (m.type === 'embedding') return null
  const loaded = m.loaded_instances?.[0]
  const context = loaded?.config?.context_length ?? Math.min(unloaded, m.max_context_length ?? unloaded)
  const about = [m.publisher, m.quantization?.name, loaded ? 'loaded' : ''].filter(Boolean).join(' · ')
  const thinking = m.capabilities?.reasoning?.allowed_options
  return {
    providerId: 'lm-studio',
    modelId: m.key,
    name: m.key,
    billing: 'local',
    price: FREE,
    ...(about ? { about } : {}),
    limits: { context, output: Math.min(8192, Math.floor(context / 4)) },
    ...(m.capabilities
      ? {
          capabilities: {
            vision: !!m.capabilities.vision,
            reasoning: !!thinking,
            ...(thinking?.includes('off') ? { reasoningLevels: ['none' as const, 'medium' as const] } : {}),
          },
        }
      : {}),
  }
}

/** LM Studio, the app that downloads and runs open models (lmstudio.ai). */
export const lmStudio: LocalProvider = {
  id: 'lm-studio',
  name: 'LM Studio',
  logo: LOGO,
  auth: 'local',
  billing: 'local',
  about: 'Open models running on this Mac, free and private. Needs LM Studio with its server on.',
  defaultUrl: 'http://localhost:1234',
  appName: 'LM Studio',
  // Installed with the app. It starts LM Studio in the background if it isn't open.
  startCommand: [join(homedir(), '.lmstudio', 'bin', 'lms'), 'server', 'start'],
  startHint: 'Open it and turn its server on (Developer → Start Server), then try again.',
  listModels: (url) =>
    reach(lmStudio, async () => {
      try {
        const { models } = (await getJson(`${url}/api/v1/models`, {})) as { models: StudioModel[] }
        return models.map((m) => studioModel(m)).filter((m): m is ModelInfo => m !== null)
      } catch (error) {
        // An LM Studio before 0.4 doesn't have it. Its OpenAI-style list has only names.
        if (!APICallError.isInstance(error) || error.statusCode !== 404) throw error
        const { data } = (await getJson(`${url}/v1/models`, {})) as { data: { id: string }[] }
        return data
          .filter((m) => !/embed/i.test(m.id))
          .map((m) => studioModel({ key: m.id }, ON_DEMAND_WINDOW))
          .filter((m): m is ModelInfo => m !== null)
      }
    }),
  // Its server speaks OpenAI's Chat Completions, with the thinking in `reasoning_content`, which
  // only the AI SDK's OpenAI-compatible provider reads. `reasoning_effort: none` turns it off.
  languageModel: (url, modelId) =>
    sayingWhenNotRunning(
      lmStudio,
      loadedFirst(
        createOpenAICompatible({ name: 'lmstudio', baseURL: `${url}/v1`, includeUsage: true }).chatModel(modelId),
        url,
      ),
    ),
  release: () => loads.release(),
  embeddingModels: (url) =>
    reach(lmStudio, async () => {
      try {
        const { models } = (await getJson(`${url}/api/v1/models`, {})) as { models: StudioModel[] }
        return models
          .filter((m) => m.type === 'embedding')
          .map((m): LocalEmbeddingModel => ({ modelId: m.key, name: m.key }))
      } catch (error) {
        // Before 0.4, only the OpenAI-style list, with names, where embedding models say "embed".
        if (!APICallError.isInstance(error) || error.statusCode !== 404) throw error
        const { data } = (await getJson(`${url}/v1/models`, {})) as { data: { id: string }[] }
        return data.filter((m) => /embed/i.test(m.id)).map((m) => ({ modelId: m.id, name: m.id }))
      }
    }),
  // LM Studio loads an embedding model when it's first asked for, and keeps it loaded a while.
  embeddingModel: (url, modelId) =>
    embeddingSayingWhenNotRunning(
      lmStudio,
      createOpenAICompatible({ name: 'lmstudio', baseURL: `${url}/v1` }).embeddingModel(modelId),
    ),
}

const loads = new StudioLoads()

/** The model, loaded with its window before each request, and kept loaded while one runs. */
const loadedFirst = (model: LanguageModelV4, url: string): LanguageModelV4 =>
  wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: 'v4',
      wrapGenerate: async ({ doGenerate }) => {
        const done = await loads.begin(url, model.modelId)
        try {
          return await doGenerate()
        } finally {
          done()
        }
      },
      wrapStream: async ({ doStream }) => {
        const done = await loads.begin(url, model.modelId)
        try {
          const result = await doStream()
          return { ...result, stream: result.stream.pipeThrough(new TransformStream({ flush: done, cancel: done })) }
        } catch (error) {
          done()
          throw error
        }
      },
    },
  })
