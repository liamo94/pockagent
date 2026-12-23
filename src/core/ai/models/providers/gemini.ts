import { createGoogleGenerativeAI, google } from '@ai-sdk/google'
import { SPEAKERS_MODEL, SPEAKERS_PRICE } from '@shared/audio'
import type { ModelInfo, ProviderLogo } from '@shared/types'
import { withProviderOptions } from '../../show-thinking'
import type { ApiKeyProvider } from '../definition'
import { chatModels } from '../model-lists'
import { getJson } from './http'

/** Gemini's spark in its own colours and gradients, from Lobe Icons (MIT) (13.8). */
const GEMINI_COLOURS =
  '<path d="M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z" fill="#3186FF"></path><path d="M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z" fill="url(#{id}-0)"></path><path d="M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z" fill="url(#{id}-1)"></path><path d="M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z" fill="url(#{id}-2)"></path><defs><linearGradient gradientUnits="userSpaceOnUse" id="{id}-0" x1="7" x2="11" y1="15.5" y2="12"><stop stop-color="#08B962"></stop><stop offset="1" stop-color="#08B962" stop-opacity="0"></stop></linearGradient><linearGradient gradientUnits="userSpaceOnUse" id="{id}-1" x1="8" x2="11.5" y1="5.5" y2="11"><stop stop-color="#F94543"></stop><stop offset="1" stop-color="#F94543" stop-opacity="0"></stop></linearGradient><linearGradient gradientUnits="userSpaceOnUse" id="{id}-2" x1="3.5" x2="17.5" y1="13.5" y2="12"><stop stop-color="#FABC12"></stop><stop offset=".46" stop-color="#FABC12" stop-opacity="0"></stop></linearGradient></defs>'

const LOGO: ProviderLogo = {
  brand: { viewBox: '0 0 24 24', light: GEMINI_COLOURS },
}

/** What Gemini's model list says about each model. */
interface GeminiModel {
  /** `models/gemini-2.5-flash` */
  name: string
  displayName?: string
  description?: string
  inputTokenLimit?: number
  outputTokenLimit?: number
  supportedGenerationMethods?: string[]
  thinking?: boolean
}

/**
 * Gemini's list also has embedding, image, video, speech and live models, older snapshots (`-001`,
 * dated previews), aliases that repeat a model (`-latest`) and variants tuned for one job
 * (`-customtools`). Keep the chat models, once each. Trying it for real (7.8) found Nano Banana
 * (images), Omni (video) and Transcribe there under names the rest didn't catch.
 */
const SKIP =
  /(embedding|image|tts|live|audio|robotics|computer-use|aqa|learnlm|nano-banana|omni|transcribe|customtools|-exp|-latest$|-\d{3}$|-\d{2}-\d{2,4}$)/
export const isGeminiChatModel = (model: GeminiModel): boolean => {
  const id = model.name.replace(/^models\//, '')
  return id.startsWith('gemini-') && !SKIP.test(id) && !!model.supportedGenerationMethods?.includes('generateContent')
}

/** The list has no dates, so the version in the name sorts it: gemini-3.1-pro before gemini-2.5-flash. */
const versionOf = (id: string): number => Number(/^gemini-(\d+(?:\.\d+)?)/.exec(id)?.[1] ?? 0)

/**
 * A model as Gemini lists it. models.dev's price and limits win when it knows the model
 * (ProviderRegistry), so these limits are for the ones it doesn't yet.
 */
export function geminiModels(listed: GeminiModel[]): ModelInfo[] {
  const ids = new Set(listed.map((m) => m.name))
  // A preview stays listed after its release: keep the released one.
  const released = (m: GeminiModel): boolean =>
    m.name.endsWith('-preview') && ids.has(m.name.slice(0, -'-preview'.length))
  const kept = listed.filter((m) => isGeminiChatModel(m) && !released(m))
  const raw = kept.map((m) => {
    const id = m.name.replace(/^models\//, '')
    return { id, name: m.displayName, created: versionOf(id) }
  })
  return chatModels('gemini', raw, () => true).map((model) => {
    const m = kept.find((k) => k.name === `models/${model.modelId}`)!
    return {
      ...model,
      ...(m.description ? { about: m.description } : {}),
      ...(m.inputTokenLimit
        ? {
            limits: {
              context: m.inputTokenLimit,
              input: m.inputTokenLimit,
              ...(m.outputTokenLimit ? { output: m.outputTokenLimit } : {}),
            },
          }
        : {}),
      // Every Gemini chat model reads images.
      capabilities: { vision: true, ...(m.thinking !== undefined ? { reasoning: m.thinking } : {}) },
    }
  })
}

const API = 'https://generativelanguage.googleapis.com/v1beta'

/**
 * Google's Gemini models, with a key from Google AI Studio. Tried with a real key in 7.8: see
 * docs/DECISIONS.md.
 */
export const gemini: ApiKeyProvider = {
  id: 'gemini',
  name: 'Gemini',
  logo: LOGO,
  auth: 'api-key',
  billing: 'per-token',
  keyUrl: 'https://aistudio.google.com/apikey',
  warmUrl: 'https://generativelanguage.googleapis.com/v1beta/models',
  billingUrl: 'https://aistudio.google.com/usage',
  keyPlaceholder: 'AIza…',
  keyNote:
    'On the free tier, Google may use your prompts and replies to improve its products. A key on a billed project isn’t used that way, and in the UK, EEA and Switzerland Google’s terms ask for one.',
  catalogueId: 'google',
  readsPdf: true,
  // Grounding with Google Search: Gemini 3 charges $14 per 1,000 searches after 5,000 free a month,
  // older models $35 per 1,000 prompts that searched: https://ai.google.dev/gemini-api/docs/pricing.
  // Before Gemini 3 it can't go with tools of ours, and the AI SDK sends only the search then.
  webSearch: {
    tools: () => ({ google_search: google.tools.googleSearch({}) }),
    price: (modelId) => (/^gemini-[3-9]/.test(modelId) ? 0.014 : 0.035),
    queries: (metadata) => {
      const queries = (metadata as { google?: { groundingMetadata?: { webSearchQueries?: unknown } } })?.google
        ?.groundingMetadata?.webSearchQueries
      return Array.isArray(queries) ? queries.filter((q): q is string => typeof q === 'string') : []
    },
    // Google's terms: a grounded reply shows with its Search Suggestions, unchanged, and they're
    // kept no longer than the law needs (docs/PROVIDER-TERMS.md#gemini).
    suggestions: (metadata) => {
      const html = (
        metadata as { google?: { groundingMetadata?: { searchEntryPoint?: { renderedContent?: unknown } } } }
      )?.google?.groundingMetadata?.searchEntryPoint?.renderedContent
      return typeof html === 'string' && html.trim() ? html : undefined
    },
    charged: (modelId, calls, queries) => {
      if (!/^gemini-[3-9]/.test(modelId)) return calls.length > 0 || queries.length > 0 ? 1 : 0
      // Gemini 3's search call carries its queries ({ queries: […] }).
      const asked = calls.reduce<number>((n, input) => {
        const listed = (input as { queries?: unknown } | null)?.queries
        return n + (Array.isArray(listed) && listed.length > 0 ? listed.length : 1)
      }, 0)
      return asked || queries.length
    },
  },
  async listModels(key) {
    const listed: GeminiModel[] = []
    let page = ''
    do {
      const body = (await getJson(
        `${API}/models?pageSize=1000${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`,
        {
          'x-goog-api-key': key,
        },
      )) as { models?: GeminiModel[]; nextPageToken?: string }
      listed.push(...(body.models ?? []))
      page = body.nextPageToken ?? ''
    } while (page)
    return geminiModels(listed)
  },
  languageModel: (key, modelId, fetch) => createGoogleGenerativeAI({ apiKey: key, fetch })(modelId),
  // Who said what (8.14): Google's transcription model labels speakers, which OpenAI's doesn't.
  // Inline audio goes up to 100 MB a request.
  speakers: {
    modelId: SPEAKERS_MODEL,
    price: SPEAKERS_PRICE,
    maxBytes: 90 * 1024 * 1024,
    model: (key, fetch) => createGoogleGenerativeAI({ apiKey: key, fetch }).transcription(SPEAKERS_MODEL),
  },
  // Pictures (14.6): Nano Banana 3, billed by the token, $1.50 a million for the prompt and $30 for
  // the picture's, about 3.4 cents at 1K (Google's price page, checked 23 December 2026).
  images: {
    modelId: 'gemini-nano-banana-3',
    name: 'Nano Banana 3',
    price: { input: 1.5, output: 30 },
    model: (key) => createGoogleGenerativeAI({ apiKey: key }).image('gemini-nano-banana-3'),
  },
  // Embeddings (14.8): gemini-embedding-001, $0.15 a million tokens (models.dev, 23 December 2026),
  // at 512 numbers rather than 3,072: like OpenAI's, it was trained so a vector's first numbers
  // carry the most. Told whether a text is a passage or a question, which it embeds differently.
  embeddings: {
    modelId: 'gemini-embedding-001',
    name: 'gemini-embedding-001',
    price: { input: 0.15, output: 0 },
    dimensions: 512,
    options: (purpose) => ({
      google: { taskType: purpose === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT' },
    }),
    model: (key) => createGoogleGenerativeAI({ apiKey: key }).embeddingModel('gemini-embedding-001'),
  },
  // Gemini's thoughts come only with `includeThoughts`, beside the level the AI SDK works out.
  showThinking: (params) =>
    params.reasoning === 'none'
      ? params
      : withProviderOptions(params, 'google', { thinkingConfig: { includeThoughts: true } }),
  // https://ai.google.dev/api/tokens: the reply's whole request, wrapped, at `:countTokens`.
  tokenCounter: {
    url: (replyUrl) => replyUrl.replace(/:\w+(\?.*)?$/, ':countTokens'),
    fields: ['contents', 'systemInstruction', 'tools', 'toolConfig', 'generationConfig'],
    body: (fields, replyUrl) => ({
      generateContentRequest: { model: /\/(models\/[^:]+):/.exec(replyUrl)?.[1], ...fields },
    }),
    read: (response) => (response as { totalTokens: number }).totalTokens,
  },
}
