import type { JSONValue, LanguageModelV4, LanguageModelV4CallOptions } from '@ai-sdk/provider'
import { createOpenRouter } from '@openrouter/ai-sdk-provider'
import { wrapLanguageModel } from 'ai'
import { strictSchema } from '@shared/structured'
import type { ModelInfo, ModelPrice } from '@shared/types'
import type { ApiKeyProvider } from '../definition'
import { getJson } from './http'

/** What OpenRouter's model list says about each model. Prices are strings, in USD a token. */
interface RouterModel {
  /** `anthropic/claude-sonnet-4.5`: the maker, then the model. */
  id: string
  name?: string
  created?: number
  description?: string
  context_length?: number
  architecture?: { input_modalities?: string[]; output_modalities?: string[] }
  pricing?: { prompt?: string; completion?: string; input_cache_read?: string; input_cache_write?: string }
  top_provider?: { max_completion_tokens?: number | null }
  supported_parameters?: string[]
}

/** USD a token, as OpenRouter writes it, to USD a million tokens, as ModelPrice has it. */
const perMillion = (value: string | undefined): number | undefined => {
  const n = Number(value)
  return value !== undefined && Number.isFinite(n) && n >= 0 ? Math.round(n * 1e6 * 1e6) / 1e6 : undefined
}

function priceOf(m: RouterModel): ModelPrice | undefined {
  const input = perMillion(m.pricing?.prompt)
  const output = perMillion(m.pricing?.completion)
  if (input === undefined || output === undefined) return undefined
  const cacheRead = perMillion(m.pricing?.input_cache_read)
  const cacheWrite = perMillion(m.pricing?.input_cache_write)
  return {
    input,
    output,
    ...(cacheRead !== undefined ? { cacheRead } : {}),
    ...(cacheWrite !== undefined ? { cacheWrite } : {}),
  }
}

/** Models that take text and write only text: chat models, not image or audio ones. */
const isChat = (m: RouterModel): boolean => {
  const out = m.architecture?.output_modalities ?? ['text']
  return out.length === 1 && out[0] === 'text' && (m.architecture?.input_modalities ?? ['text']).includes('text')
}

/**
 * OpenRouter's list, newest first, with its own prices, limits and capabilities: it knows every
 * model it routes to, so there's no need for models.dev here.
 */
export function routerModels(listed: RouterModel[]): ModelInfo[] {
  return listed
    .filter(isChat)
    .sort((a, b) => (b.created ?? 0) - (a.created ?? 0) || a.id.localeCompare(b.id))
    .map((m) => {
      const price = priceOf(m)
      const inputs = m.architecture?.input_modalities ?? []
      const output = m.top_provider?.max_completion_tokens
      return {
        providerId: 'openrouter',
        modelId: m.id,
        name: m.name ?? m.id,
        ...(price ? { price } : {}),
        ...(m.description ? { about: m.description.split('\n')[0] } : {}),
        ...(m.context_length ? { limits: { context: m.context_length, ...(output ? { output } : {}) } } : {}),
        capabilities: {
          vision: inputs.includes('image'),
          pdf: inputs.includes('file'),
          reasoning: !!m.supported_parameters?.includes('reasoning'),
          tools: !!m.supported_parameters?.includes('tools'),
          // A host without it ignores the schema, so the reply shape is asked for in words.
          structuredOutput: !!m.supported_parameters?.includes('structured_outputs'),
        },
      }
    })
}

/**
 * What the picker lists until you choose: from each maker, its newest model of each kind here,
 * flagship and cheap. Free (`:free`) and other variants aren't on it; Settings adds them.
 */
const SHORT_LIST: [maker: string, kind: RegExp, not?: RegExp][] = [
  ['anthropic', /sonnet/],
  ['anthropic', /haiku/],
  ['openai', /^gpt-\d/, /mini|nano|pro|codex|oss|chat|audio|search|image/],
  ['openai', /^gpt-\d.*mini/, /audio|search/],
  ['google', /^gemini-.*-pro/, /image|tts/],
  ['google', /^gemini-.*-flash/, /lite|image|tts/],
  ['deepseek', /./, /distill|prover/],
  ['qwen', /^qwen/, /vl|coder|math|guard|embed/],
  ['meta-llama', /llama/, /guard|vision/],
  ['mistralai', /mistral-(medium|large)/],
]

export function routerShortList(models: ModelInfo[]): string[] {
  const picked = SHORT_LIST.map(([maker, kind, not]) =>
    models.find((m) => {
      const [from, name = ''] = m.modelId.split('/')
      return from === maker && !name.includes(':') && kind.test(name) && !not?.test(name)
    }),
  )
  return [...new Set(picked.flatMap((m) => (m ? [m.modelId] : [])))]
}

/**
 * OpenRouter's provider ignores the AI SDK's thinking level and takes its own `reasoning`
 * setting, so the level goes there. It has no Max: Extra high is its top.
 */
export function withReasoning(params: LanguageModelV4CallOptions): LanguageModelV4CallOptions {
  const level = params.reasoning
  if (!level || level === 'provider-default') return params
  const effort = level === 'max' ? 'xhigh' : level
  const own = (params.providerOptions?.openrouter ?? {}) as Record<string, unknown>
  return { ...params, providerOptions: { ...params.providerOptions, openrouter: { ...own, reasoning: { effort } } } }
}

/**
 * OpenRouter's provider asks for strict structured output, which OpenAI's models refuse for a
 * schema that leaves a field optional (strictSchema). A schema you wrote yourself that isn't strict
 * goes non-strict: `providerOptions.openrouter` is spread over the request body, so this replaces
 * the provider's `response_format`.
 */
export function strictWhenItCan(params: LanguageModelV4CallOptions): LanguageModelV4CallOptions {
  const format = params.responseFormat
  if (format?.type !== 'json' || !format.schema || strictSchema(format.schema)) return params
  const own = (params.providerOptions?.openrouter ?? {}) as Record<string, unknown>
  const loose = { name: format.name ?? 'response', schema: format.schema as JSONValue, strict: false }
  return {
    ...params,
    providerOptions: {
      ...params.providerOptions,
      openrouter: { ...own, response_format: { type: 'json_schema', json_schema: loose } },
    },
  }
}

const API = 'https://openrouter.ai/api/v1'

/**
 * Hundreds of models from every maker, through one key and one bill. Untested against the real API
 * so far: see docs/DECISIONS.md.
 */
export const openrouter: ApiKeyProvider = {
  id: 'openrouter',
  name: 'OpenRouter',
  auth: 'api-key',
  billing: 'per-token',
  keyUrl: 'https://openrouter.ai/settings/keys',
  billingUrl: 'https://openrouter.ai/settings/credits',
  keyPlaceholder: 'sk-or-…',
  async listModels(key) {
    const auth = { Authorization: `Bearer ${key}` }
    // The model list is public, so it can't tell a bad key. This can.
    await getJson(`${API}/key`, auth)
    const body = (await getJson(`${API}/models`, auth)) as { data: RouterModel[] }
    return routerModels(body.data)
  },
  shortList: routerShortList,
  languageModel: (key, modelId, fetch): LanguageModelV4 =>
    wrapLanguageModel({
      // Usage accounting puts what the call cost in its metadata (core/ai/usage.ts).
      model: createOpenRouter({ apiKey: key, fetch, compatibility: 'strict', appName: 'pockagent' }).chat(modelId, {
        usage: { include: true },
      }),
      middleware: {
        specificationVersion: 'v4',
        transformParams: async ({ params }) => strictWhenItCan(withReasoning(params)),
      },
    }),
}
