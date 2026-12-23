import { createXai, xai as xaiSdk } from '@ai-sdk/xai'
import type { ModelCapabilities, ModelInfo, ProviderLogo } from '@shared/types'
import type { ApiKeyProvider } from '../definition'
import { chatModels } from '../model-lists'
import { getJson } from './http'
import { BLACK_AND_WHITE, brandMark } from './logo'

/**
 * SpaceXSI's symbol, from its brand page's files (spacexsi.com/brand, `spacex-symbol-black.svg` and
 * `-white.svg`), black or white as they come: "Use the files as they are". Its path as drawn there,
 * in a box round it; a wide mark, so it sits centred in the square with room above and below.
 */
const LOGO: ProviderLogo = {
  brand: brandMark(
    'M146.805 0.544922V0.561523C141.398 1.00137 120.15 3.63015 105.414 18.4062H99.9458L100.557 17.7988C103.641 14.8268 117.282 2.23051 146.803 0.542969L146.805 0.544922ZM120.998 18.4043H115.584L110.775 14.9082H110.777C111.663 14.2168 112.602 13.5232 113.51 12.9014L120.998 18.4043ZM109.604 9.87891C108.627 10.4554 107.562 11.1202 106.646 11.7334L100.298 7.09863H105.705L109.604 9.87891ZM109.607 9.88086L109.604 9.87891L109.607 9.87793V9.88086Z',
    BLACK_AND_WHITE,
    { viewBox: '99.9458 -13.9506 46.8592 46.8592', evenOdd: false },
  ),
}

/** Where the Grok API answers: its docs moved from api.x.ai to api.grok.com, and keys work on both. */
const API = 'https://api.grok.com/v1'

/** SpaceXSI's list has image, video and voice models too; keep the Grok chat models. */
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
 * SpaceXSI's Grok models, with a key from console.x.ai (12.9). Through the AI SDK's xAI provider, on
 * the Responses API. Prices and the dearer rate past 200K tokens come from models.dev. The company
 * was xAI until 2026 (SpaceXAI in July, SpaceX Super Intelligence in October); its id, key prefix,
 * `XAI_API_KEY` and the SDK's package still say xai.
 */
export const xai: ApiKeyProvider = {
  id: 'xai',
  name: 'SpaceXSI',
  formerly: 'xAI',
  logo: LOGO,
  auth: 'api-key',
  billing: 'per-token',
  keyUrl: 'https://console.x.ai',
  warmUrl: `${API}/models`,
  billingUrl: 'https://console.x.ai',
  keyPlaceholder: 'xai-…',
  keyNote: 'SpaceX Super Intelligence, formerly xAI. Its API is for business use by adults, under its own terms.',
  catalogueId: 'xai',
  // PDFs inline need SpaceXSI's Files API (the SDK refuses them as data), so they go as their text.
  // SpaceXSI caches a prompt by itself; `prompt_cache_key` sends a chat's requests to the server that
  // holds its cache, as OpenRouter's session keeps a chat on one host.
  sameHost: (chatId) => ({ xai: { promptCacheKey: chatId } }),
  // SpaceXSI's own web search, $5 per 1,000 calls: https://docs.grok.com/developers/pricing.
  webSearch: {
    tools: () => ({ web_search: xaiSdk.tools.webSearch({}) }),
    price: () => 0.005,
  },
  async listModels(key) {
    const body = (await getJson(`${API}/models`, {
      Authorization: `Bearer ${key}`,
    })) as { data: { id: string; created: number }[] }
    return chatModels('xai', body.data, isXaiChatModel).map((m): ModelInfo => {
      const thinking = xaiThinking(m.modelId)
      const named = { ...m, name: xaiName(m.modelId) }
      return thinking ? { ...named, capabilities: thinking } : named
    })
  },
  languageModel: (key, modelId, fetch) => createXai({ apiKey: key, baseURL: API, fetch })(modelId),
  // Pictures (14.6): Grok Imagine Image 2.0, by the picture: 4 cents at 1K (SpaceXSI's price page,
  // checked 23 December 2026).
  images: {
    modelId: 'grok-imagine-image-2.0',
    name: 'Grok Imagine Image 2.0',
    price: { input: 0, output: 0, image: 0.04 },
    model: (key) => createXai({ apiKey: key, baseURL: API }).image('grok-imagine-image-2.0'),
  },
}
