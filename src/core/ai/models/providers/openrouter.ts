import type { JSONValue, LanguageModelV4, LanguageModelV4CallOptions } from '@ai-sdk/provider'
import { createOpenRouter } from '@openrouter/ai-sdk-provider'
import { wrapLanguageModel } from 'ai'
import { isRouterClaude } from '@shared/cache-warmth'
import { strictSchema } from '@shared/structured'
import type { ModelInfo, ModelPrice, PriceTier, ProviderLogo, ReasoningLevel } from '@shared/types'
import { atDefault, withProviderOptions } from '../../show-thinking'
import type { ApiKeyProvider } from '../definition'
import { thinksByDefault } from './anthropic'
import { getJson } from './http'
import { brandMark } from './logo'

/**
 * OpenRouter's glyph, from its own brand files (openrouter.ai/brand, 13.8): Grape on light
 * backgrounds and Volt on dark, as they say.
 */
const LOGO: ProviderLogo = {
  brand: brandMark(
    'M795.893 0C915.776 0 1012.95 97.9963 1012.95 218.88C1012.95 339.764 915.776 437.76 795.893 437.76L1011.2 654.869C1038.55 682.447 1019.18 729.6 980.504 729.6H361.77C161.97 729.6 0 566.273 0 364.8C0 163.327 161.97 0 361.77 0L795.893 0ZM361.77 145.92C241.89 145.92 144.708 243.916 144.708 364.8C144.708 485.684 241.89 583.68 361.77 583.68C481.649 583.68 578.831 485.684 578.831 364.8C578.831 243.916 481.649 145.92 361.77 145.92Z',
    { light: '#7624F4', dark: '#C8FF00' },
    { viewBox: '0 0 1024 730', evenOdd: false },
  ),
}

/** What OpenRouter's model list says about each model. Prices are strings, in USD a token. */
interface RouterModel {
  /** `anthropic/claude-sonnet-4.5`: the maker, then the model. */
  id: string
  name?: string
  created?: number
  description?: string
  context_length?: number
  architecture?: { input_modalities?: string[]; output_modalities?: string[] }
  pricing?: {
    prompt?: string
    completion?: string
    input_cache_read?: string
    /** Writing to the cache: for Claude, the 5-minute cache. */
    input_cache_write?: string
    /** Writing to Claude's 1-hour cache. */
    input_cache_write_1h?: string
    /** Higher prices for a prompt of at least `min_prompt_tokens` (7.23). */
    overrides?: (Omit<NonNullable<RouterModel['pricing']>, 'overrides'> & { min_prompt_tokens?: number })[]
  }
  top_provider?: { max_completion_tokens?: number | null }
  supported_parameters?: string[]
  /** How it thinks: whether it can stop, and the efforts it takes (`none` among them when it can). */
  reasoning?: { mandatory?: boolean; supported_efforts?: string[] }
}

/** USD a token, as OpenRouter writes it, to USD a million tokens, as ModelPrice has it. */
const perMillion = (value: string | undefined): number | undefined => {
  const n = Number(value)
  return value !== undefined && Number.isFinite(n) && n >= 0 ? Math.round(n * 1e6 * 1e6) / 1e6 : undefined
}

function pricesOf(pricing: RouterModel['pricing']): Omit<ModelPrice, 'tiers'> | undefined {
  const input = perMillion(pricing?.prompt)
  const output = perMillion(pricing?.completion)
  if (input === undefined || output === undefined) return undefined
  const cacheRead = perMillion(pricing?.input_cache_read)
  const cacheWrite = perMillion(pricing?.input_cache_write)
  const cacheWriteHour = perMillion(pricing?.input_cache_write_1h)
  return {
    input,
    output,
    ...(cacheRead !== undefined ? { cacheRead } : {}),
    ...(cacheWrite !== undefined ? { cacheWrite } : {}),
    ...(cacheWriteHour !== undefined ? { cacheWriteHour } : {}),
  }
}

function priceOf(m: RouterModel): ModelPrice | undefined {
  const price = pricesOf(m.pricing)
  if (!price) return undefined
  // A long prompt's prices (7.23): Claude Haiku 5.5 is five times as much from 100K tokens.
  const tiers: PriceTier[] = []
  for (const override of m.pricing?.overrides ?? []) {
    const min = override.min_prompt_tokens
    const tier = pricesOf(override)
    if (tier && typeof min === 'number' && min > 0) tiers.push({ above: min - 1, ...tier })
  }
  return tiers.length > 0 ? { ...price, tiers: tiers.sort((a, b) => a.above - b.above) } : price
}

/** OpenRouter's own scale, for a model that thinks without saying which efforts it takes. */
const ROUTER_EFFORTS: ReasoningLevel[] = ['none', 'low', 'medium', 'high', 'xhigh']
const LEVELS = new Set<string>(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])

/**
 * The thinking levels a model takes, from what the list says (7.8): its efforts, or OpenRouter's
 * scale, without Off for one that has to think. A title asks for the least, which for such a model
 * is its lowest rather than an Off it refuses.
 */
function routerLevels(m: RouterModel): ReasoningLevel[] {
  const efforts = (m.reasoning?.supported_efforts ?? []).filter((e): e is ReasoningLevel => LEVELS.has(e))
  if (efforts.length) return efforts
  return m.reasoning?.mandatory ? ROUTER_EFFORTS.filter((e) => e !== 'none') : ROUTER_EFFORTS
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
          ...(m.supported_parameters?.includes('reasoning') ? { reasoningLevels: routerLevels(m) } : {}),
          tools: !!m.supported_parameters?.includes('tools'),
          // A host without it ignores the schema, so the reply shape is asked for in words.
          structuredOutput: !!m.supported_parameters?.includes('structured_outputs'),
        },
      }
    })
}

/**
 * What the picker lists until you choose: from each maker, its newest model of each kind here,
 * flagship and cheap. Free (`:free`) and other variants aren't on it; Settings adds them. The names
 * change with each family: 7.8 found GPT-6's Astra (flagship), Sol, Terra and Luna (cheap), and
 * Gemini 4's Argon (flagship), so a new family may need its names here.
 */
const SHORT_LIST: [maker: string, kind: RegExp, not?: RegExp][] = [
  ['anthropic', /sonnet/],
  ['anthropic', /haiku/],
  ['openai', /^gpt-\d/, /mini|nano|pro|codex|oss|chat|audio|search|image|cyber|sol|terra|luna/],
  ['openai', /^gpt-\d.*(mini|luna)/, /audio|search|pro/],
  ['google', /^gemini-.*-(pro|argon)/, /image|tts|customtools/],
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
 * setting, so the level goes there, already one the model takes (routerLevels, levelToSend).
 */
export function withReasoning(params: LanguageModelV4CallOptions): LanguageModelV4CallOptions {
  const effort = params.reasoning
  if (!effort || effort === 'provider-default') return params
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

/**
 * OpenRouter sends a request to any host serving the model, and some ignore a JSON schema. With a
 * reply shape, it may only go to one that takes it (`provider.require_parameters`), Liam's choice
 * at 7.8: fewer hosts, but the shape holds.
 */
export function schemaRequired(params: LanguageModelV4CallOptions): LanguageModelV4CallOptions {
  if (params.responseFormat?.type !== 'json' || !params.responseFormat.schema) return params
  const own = (params.providerOptions?.openrouter ?? {}) as Record<string, unknown>
  const provider = { ...(own.provider as Record<string, unknown> | undefined), require_parameters: true }
  return { ...params, providerOptions: { ...params.providerOptions, openrouter: { ...own, provider } } }
}

const API = 'https://openrouter.ai/api/v1'

/**
 * Hundreds of models from every maker, through one key and one bill. Tried with a real key in 7.8:
 * see docs/DECISIONS.md.
 */
export const openrouter: ApiKeyProvider = {
  id: 'openrouter',
  name: 'OpenRouter',
  logo: LOGO,
  auth: 'api-key',
  billing: 'per-token',
  keyUrl: 'https://openrouter.ai/settings/keys',
  warmUrl: 'https://openrouter.ai/api/v1/',
  billingUrl: 'https://openrouter.ai/settings/credits',
  keyPlaceholder: 'sk-or-…',
  // Claude caches only up to the breakpoints a request marks, and OpenRouter passes them through
  // (7.9). Its other models cache on their own, or not at all.
  cacheBreakpoints: isRouterClaude,
  // Each host keeps its own cache, so a chat stays on one: the chat's id, which says nothing about
  // what's in it. OpenRouter keeps it there until it's been quiet for an hour.
  sameHost: (chatId) => ({ openrouter: { session_id: chatId } }),
  // Claude here thinks at Default too, and its thought comes back empty (7.18). Turning reasoning
  // on without an effort leaves the thinking to Claude, and OpenRouter then asks for the summary.
  showThinking: (params, modelId) =>
    atDefault(params) && isRouterClaude(modelId) && thinksByDefault(modelId)
      ? withProviderOptions(params, 'openrouter', { reasoning: { enabled: true } })
      : params,
  async listModels(key) {
    const auth = { Authorization: `Bearer ${key}` }
    // The model list is public, so it can't tell a bad key. This can.
    await getJson(`${API}/key`, auth)
    const body = (await getJson(`${API}/models`, auth)) as { data: RouterModel[] }
    return routerModels(body.data)
  },
  shortList: routerShortList,
  // OpenRouter's search runs the model's own where it has one, else Exa's; what it cost comes back
  // in the call's usage (`cost`), so no price here: https://openrouter.ai/docs/guides/features/server-tools/web-search.
  webSearch: {
    tools: () => ({ web_search: createOpenRouter({ apiKey: '' }).tools.webSearch({ maxResults: 5 }) }),
  },
  languageModel: (key, modelId, fetch): LanguageModelV4 =>
    wrapLanguageModel({
      // Usage accounting puts what the call cost in its metadata (core/ai/usage.ts).
      model: createOpenRouter({ apiKey: key, fetch, compatibility: 'strict', appName: 'pockagent' }).chat(modelId, {
        usage: { include: true },
      }),
      middleware: {
        specificationVersion: 'v4',
        transformParams: async ({ params }) => schemaRequired(strictWhenItCan(withReasoning(params))),
      },
    }),
}
