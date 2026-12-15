import { homedir } from 'node:os'
import { join } from 'node:path'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import type { LanguageModelV4 } from '@ai-sdk/provider'
import { APICallError, wrapLanguageModel } from 'ai'
import type { ModelInfo, ProviderLogo } from '@shared/types'
import type { LocalProvider } from '../definition'
import { getJson } from './http'
import { StudioLoads, windowFor } from './lm-studio-loads'
import { FREE, reach, sayingWhenNotRunning } from './local'

/** LM Studio's mark, from Lobe Icons (MIT), drawn in the text colour (12.8). */
const LOGO: ProviderLogo = {
  d: 'M2.84 2a1.273 1.273 0 100 2.547h10.287a1.274 1.274 0 000-2.547H2.84zM7.935 5.33a1.273 1.273 0 000 2.548H18.22a1.274 1.274 0 000-2.547H7.935zM3.624 9.935c0-.704.57-1.274 1.274-1.274h10.286a1.273 1.273 0 010 2.547H4.898c-.703 0-1.274-.57-1.274-1.273zM1.273 12.188a1.273 1.273 0 100 2.547H11.56a1.274 1.274 0 000-2.547H1.273zM3.624 16.792c0-.704.57-1.274 1.274-1.274h10.286a1.273 1.273 0 110 2.547H4.898c-.703 0-1.274-.57-1.274-1.273zM13.029 18.849a1.273 1.273 0 100 2.547h5.78a1.273 1.273 0 100-2.547h-5.78z',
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
