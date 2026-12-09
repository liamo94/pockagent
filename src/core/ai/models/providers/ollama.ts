import type { LanguageModelV4CallOptions, LanguageModelV4Prompt } from '@ai-sdk/provider'
import { wrapLanguageModel } from 'ai'
import { createOllama } from 'ollama-ai-provider-v2'
import type { ModelInfo, ModelLimits } from '@shared/types'
import type { LocalProvider } from '../definition'
import { getJson, postJson } from './http'
import { FREE, reach, sayingWhenNotRunning } from './local'

/** What `/api/tags` says about each model you've pulled. */
interface Tag {
  /** `qwen3:8b`, or `llama3.2:latest` */
  name: string
  modified_at?: string
  details?: { parameter_size?: string; quantization_level?: string }
}

/** What `/api/show` says about one: what it can do, and its trained window among the rest. */
interface Shown {
  /** `completion`, `vision`, `tools`, `thinking`, `embedding`… */
  capabilities?: string[]
  model_info?: Record<string, unknown>
}

/**
 * The most pockagent asks Ollama for. Ollama runs a model with a small window unless asked (4K on
 * many installs) and quietly drops the start of a longer prompt, so the model just forgets. Asking
 * for more costs memory, and 32K fits most Macs.
 */
export const OLLAMA_WINDOW = 32_768

/** The window to ask for: the model's own, up to OLLAMA_WINDOW, with a share kept for the reply. */
export function ollamaLimits(trained: number | undefined): ModelLimits {
  const context = Math.min(trained ?? OLLAMA_WINDOW, OLLAMA_WINDOW)
  return { context, output: Math.min(8192, Math.floor(context / 4)) }
}

/** The window it was trained for, which `model_info` keeps under `<architecture>.context_length`. */
const trainedWindow = (info: Shown['model_info']): number | undefined => {
  const found = Object.entries(info ?? {}).find(([key]) => key.endsWith('.context_length'))?.[1]
  return typeof found === 'number' && found > 0 ? found : undefined
}

/** A pulled model as pockagent lists it. Ollama takes thinking only on or off: Off and Medium. */
export function ollamaModel(tag: Tag, shown: Shown | null): ModelInfo | null {
  const can = shown?.capabilities
  // Embedding models can't chat.
  if (can && !can.includes('completion')) return null
  const thinks = !!can?.includes('thinking')
  const size = [tag.details?.parameter_size, tag.details?.quantization_level].filter(Boolean).join(' · ')
  return {
    providerId: 'ollama',
    modelId: tag.name,
    name: tag.name.replace(/:latest$/, ''),
    billing: 'local',
    price: FREE,
    ...(size ? { about: size } : {}),
    limits: ollamaLimits(trainedWindow(shown?.model_info)),
    ...(can
      ? {
          capabilities: {
            vision: can.includes('vision'),
            tools: can.includes('tools'),
            reasoning: thinks,
            ...(thinks ? { reasoningLevels: ['none' as const, 'medium' as const] } : {}),
          },
        }
      : {}),
  }
}

/**
 * Asks for the model's window (`num_ctx`), and keeps thinking on for Default: the AI SDK provider
 * sends `think: false` unless a level is given, which would turn off a model that thinks.
 *
 * Also asks for the longest reply (`num_predict`): what the call says, else the share of the window
 * kept for the reply. Unasked, Ollama never stops a model that repeats itself: it drops the start
 * of the window and writes on. The provider sends the call's as `max_output_tokens`, which Ollama
 * ignores. And it fails on an image given as bytes, so images go as base64. (Both found trying the
 * real app, 7.10.)
 */
export function ollamaParams(
  params: LanguageModelV4CallOptions,
  info: ModelInfo | undefined,
): LanguageModelV4CallOptions {
  const own = (params.providerOptions?.ollama ?? {}) as { options?: Record<string, unknown>; think?: boolean }
  const byDefault = (!params.reasoning || params.reasoning === 'provider-default') && info?.capabilities?.reasoning
  const context = info?.limits?.context ?? OLLAMA_WINDOW
  const longest = params.maxOutputTokens ?? info?.limits?.output
  return {
    ...params,
    prompt: imagesAsBase64(params.prompt),
    providerOptions: {
      ...params.providerOptions,
      ollama: {
        ...own,
        ...(byDefault ? { think: true } : {}),
        options: { ...own.options, num_ctx: context, ...(longest ? { num_predict: longest } : {}) },
      },
    },
  }
}

/** Your messages with each image's bytes as a base64 string, which the provider passes through. */
const imagesAsBase64 = (prompt: LanguageModelV4Prompt): LanguageModelV4Prompt =>
  prompt.map((message) =>
    message.role !== 'user'
      ? message
      : {
          ...message,
          content: message.content.map((part) =>
            part.type === 'file' && part.data.type === 'data' && part.data.data instanceof Uint8Array
              ? { ...part, data: { type: 'data', data: Buffer.from(part.data.data).toString('base64') } }
              : part,
          ),
        },
  )

/** Ollama, the app that runs open models on your Mac (ollama.com). */
export const ollama: LocalProvider = {
  id: 'ollama',
  name: 'Ollama',
  auth: 'local',
  billing: 'local',
  about: 'Open models running on this Mac, free and private. Needs the Ollama app, with a model pulled.',
  defaultUrl: 'http://localhost:11434',
  appName: 'Ollama',
  startHint: 'Open it, then try again.',
  listModels: (url) =>
    reach(ollama, async () => {
      const { models } = (await getJson(`${url}/api/tags`, {})) as { models?: Tag[] }
      const listed = await Promise.all(
        (models ?? []).map(async (tag) => {
          const shown = (await postJson(`${url}/api/show`, { model: tag.name }).catch(() => null)) as Shown | null
          return ollamaModel(tag, shown)
        }),
      )
      // Newest pulled first.
      return listed
        .filter((m): m is ModelInfo => m !== null)
        .sort((a, b) => modifiedAt(models!, b) - modifiedAt(models!, a))
    }),
  languageModel: (url, modelId, info) =>
    sayingWhenNotRunning(
      ollama,
      wrapLanguageModel({
        model: createOllama({ baseURL: `${url}/api` }).chat(modelId),
        middleware: { specificationVersion: 'v4', transformParams: async ({ params }) => ollamaParams(params, info) },
      }),
    ),
}

const modifiedAt = (tags: Tag[], model: ModelInfo): number =>
  Date.parse(tags.find((t) => t.name === model.modelId)?.modified_at ?? '') || 0
