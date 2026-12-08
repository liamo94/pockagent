import { createOpenAI } from '@ai-sdk/openai'
import { APICallError } from 'ai'
import type { ModelInfo } from '@shared/types'
import type { LocalProvider } from '../definition'
import { getJson } from './http'
import { FREE, reach, sayingWhenNotRunning } from './local'

/** What LM Studio's own `/api/v0/models` says about each model you've downloaded. */
interface StudioModel {
  id: string
  /** `llm`, `vlm` (reads images) or `embeddings` */
  type?: string
  publisher?: string
  quantization?: string
  state?: 'loaded' | 'not-loaded'
  max_context_length?: number
  /** The window it was loaded with, when it's loaded. */
  loaded_context_length?: number
}

/**
 * The window LM Studio loads a model with when a request asks for one that isn't loaded, unless
 * its settings say otherwise. Its OpenAI-style API can't ask for more.
 */
export const LM_STUDIO_WINDOW = 4096

/**
 * A downloaded model as pockagent lists it. LM Studio picks the window when it loads the model, so
 * that's the limit: the one it's loaded with, or what it'll load with.
 */
export function studioModel(m: StudioModel): ModelInfo | null {
  if (m.type === 'embeddings') return null
  const context = m.loaded_context_length ?? Math.min(LM_STUDIO_WINDOW, m.max_context_length ?? LM_STUDIO_WINDOW)
  const about = [m.publisher, m.quantization, m.state === 'loaded' ? 'loaded' : ''].filter(Boolean).join(' · ')
  return {
    providerId: 'lm-studio',
    modelId: m.id,
    name: m.id,
    billing: 'local',
    price: FREE,
    ...(about ? { about } : {}),
    limits: { context, output: Math.min(8192, Math.floor(context / 4)) },
    ...(m.type ? { capabilities: { vision: m.type === 'vlm' } } : {}),
  }
}

/** LM Studio, the app that downloads and runs open models (lmstudio.ai). Untested against the real app so far. */
export const lmStudio: LocalProvider = {
  id: 'lm-studio',
  name: 'LM Studio',
  auth: 'local',
  billing: 'local',
  about: 'Open models running on this Mac, free and private. Needs LM Studio with its server on.',
  defaultUrl: 'http://localhost:1234',
  appName: 'LM Studio',
  startHint: 'Open it and turn its server on (Developer → Start Server), then try again.',
  listModels: (url) =>
    reach(lmStudio, async () => {
      try {
        const { data } = (await getJson(`${url}/api/v0/models`, {})) as { data: StudioModel[] }
        return data.map(studioModel).filter((m): m is ModelInfo => m !== null)
      } catch (error) {
        // An older LM Studio has only the OpenAI-style list: names, nothing else.
        if (!APICallError.isInstance(error) || error.statusCode !== 404) throw error
        const { data } = (await getJson(`${url}/v1/models`, {})) as { data: { id: string }[] }
        return data
          .filter((m) => !/embed/i.test(m.id))
          .map((m) => studioModel({ id: m.id }))
          .filter((m): m is ModelInfo => m !== null)
      }
    }),
  // Its server speaks OpenAI's Chat Completions. It takes no key, but the SDK wants one.
  languageModel: (url, modelId) =>
    sayingWhenNotRunning(lmStudio, createOpenAI({ baseURL: `${url}/v1`, apiKey: 'lm-studio' }).chat(modelId)),
}
