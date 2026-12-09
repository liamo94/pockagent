import { homedir } from 'node:os'
import { join } from 'node:path'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { APICallError } from 'ai'
import type { ModelInfo } from '@shared/types'
import type { LocalProvider } from '../definition'
import { getJson } from './http'
import { FREE, reach, sayingWhenNotRunning } from './local'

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
 * its settings say otherwise: 4K before 0.4, 8K since. Its OpenAI-style API can't ask for more.
 */
export const LM_STUDIO_WINDOW = 4096

/**
 * A downloaded model as pockagent lists it. LM Studio picks the window when it loads the model, so
 * that's the limit: the one it's loaded with, or what it'll load with. A model that can stop
 * thinking offers Off and Medium (on), as Ollama's do.
 */
export function studioModel(m: StudioModel): ModelInfo | null {
  if (m.type === 'embedding') return null
  const loaded = m.loaded_instances?.[0]
  const context = loaded?.config?.context_length ?? Math.min(LM_STUDIO_WINDOW, m.max_context_length ?? LM_STUDIO_WINDOW)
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
        return models.map(studioModel).filter((m): m is ModelInfo => m !== null)
      } catch (error) {
        // An LM Studio before 0.4 doesn't have it. Its OpenAI-style list has only names.
        if (!APICallError.isInstance(error) || error.statusCode !== 404) throw error
        const { data } = (await getJson(`${url}/v1/models`, {})) as { data: { id: string }[] }
        return data
          .filter((m) => !/embed/i.test(m.id))
          .map((m) => studioModel({ key: m.id }))
          .filter((m): m is ModelInfo => m !== null)
      }
    }),
  // Its server speaks OpenAI's Chat Completions, with the thinking in `reasoning_content`, which
  // only the AI SDK's OpenAI-compatible provider reads. `reasoning_effort: none` turns it off.
  languageModel: (url, modelId) =>
    sayingWhenNotRunning(
      lmStudio,
      createOpenAICompatible({ name: 'lmstudio', baseURL: `${url}/v1`, includeUsage: true }).chatModel(modelId),
    ),
}
