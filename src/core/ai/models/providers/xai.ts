import { createXai, xai as xaiSdk } from '@ai-sdk/xai'
import type { ModelCapabilities, ModelInfo, ProviderLogo } from '@shared/types'
import type { ApiKeyProvider } from '../definition'
import { chatModels } from '../model-lists'
import { getJson } from './http'
import { BLACK_AND_WHITE, brandMark } from './logo'

/** xAI's mark, from Lobe Icons (MIT), black or white as xAI's own files are (13.8). */
const LOGO: ProviderLogo = {
  brand: brandMark(
    'M6.469 8.776L16.512 23h-4.464L2.005 8.776H6.47zm-.004 7.9l2.233 3.164L6.467 23H2l4.465-6.324zM22 2.582V23h-3.659V7.764L22 2.582zM22 1l-9.952 14.095-2.233-3.163L17.533 1H22z',
    BLACK_AND_WHITE,
  ),
}

/** xAI's list has image, video and voice models too; keep the Grok chat models. */
export const isXaiChatModel = (id: string): boolean => /^grok-/.test(id) && !/(imagine|image|video|voice|tts)/.test(id)

/**
 * A Grok model's name from its id, without the date: "grok-4.20-0309-non-reasoning" is
 * "Grok 4.20 Non-Reasoning", and "grok-4-1-fast-reasoning" "Grok 4.1 Fast Reasoning".
 */
export function xaiName(modelId: string): string {
  return modelId
    .replace(/^grok-(\d+)-(\d+)(?=-|$)/, 'grok-$1.$2')
    .replace(/-\d{4}(?=-|$)/, '')
    .replace(/(non|multi)-(reasoning|agent)/g, '$1_$2')
    .split('-')
    .map((word) =>
      word
        .split('_')
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join('-'),
    )
    .join(' ')
}

/**
 * The thinking levels a Grok model takes, copied from the AI SDK's table of xAI's models in 5.0.37:
 * Grok 4.5 takes Low to High and 4.6 on up to Extra high, none of them Off. 5.0.69 exports its table
 * (`xaiModelCapabilities`), whose Grok 4.5 takes Extra high too; moving to it is in ROADMAP.md.
 * the fixed reasoning models (Grok 4, 4.20's, the fast ones) think at their own pace, with no level
 * to choose; the non-reasoning ones don't think. One it doesn't know is left to models.dev.
 */
export function xaiThinking(modelId: string): ModelCapabilities | undefined {
  if (/non-reasoning$/.test(modelId)) return { reasoning: false }
  if (/^grok-4\.5(-|$)/.test(modelId)) return { reasoning: true, reasoningLevels: ['low', 'medium', 'high'] }
  if (/^grok-(4\.[6-9]|[5-9])(\.|-|$)/.test(modelId))
    return { reasoning: true, reasoningLevels: ['low', 'medium', 'high', 'xhigh'] }
  if (/reasoning$|^grok-4(-|$)|^grok-code-/.test(modelId)) return { reasoning: true, reasoningLevels: [] }
  return undefined
}

/**
 * xAI's Grok models, with a key from console.x.ai (12.9). Through the AI SDK's xAI provider, on
 * the Responses API. Prices and the dearer rate past 200K tokens come from models.dev.
 */
export const xai: ApiKeyProvider = {
  id: 'xai',
  name: 'xAI',
  logo: LOGO,
  auth: 'api-key',
  billing: 'per-token',
  keyUrl: 'https://console.x.ai',
  warmUrl: 'https://api.x.ai/v1/models',
  billingUrl: 'https://console.x.ai',
  keyPlaceholder: 'xai-…',
  catalogueId: 'xai',
  // PDFs inline need xAI's Files API (the SDK refuses them as data), so they go as their text.
  // xAI caches a prompt by itself; `prompt_cache_key` sends a chat's requests to the server that
  // holds its cache, as OpenRouter's session keeps a chat on one host.
  sameHost: (chatId) => ({ xai: { promptCacheKey: chatId } }),
  // xAI's own web search, $5 per 1,000 calls: https://docs.grok.com/developers/pricing.
  webSearch: {
    tools: () => ({ web_search: xaiSdk.tools.webSearch({}) }),
    price: () => 0.005,
  },
  async listModels(key) {
    const body = (await getJson('https://api.x.ai/v1/models', {
      Authorization: `Bearer ${key}`,
    })) as { data: { id: string; created: number }[] }
    return chatModels('xai', body.data, isXaiChatModel).map((m): ModelInfo => {
      const thinking = xaiThinking(m.modelId)
      const named = { ...m, name: xaiName(m.modelId) }
      return thinking ? { ...named, capabilities: thinking } : named
    })
  },
  languageModel: (key, modelId, fetch) => createXai({ apiKey: key, fetch })(modelId),
  // Pictures (14.6): Grok Imagine Image 2.0, by the picture: 4 cents at 1K (xAI's price page,
  // checked 23 December 2026).
  images: {
    modelId: 'grok-imagine-image-2.0',
    name: 'Grok Imagine Image 2.0',
    price: { input: 0, output: 0, image: 0.04 },
    model: (key) => createXai({ apiKey: key }).image('grok-imagine-image-2.0'),
  },
}
