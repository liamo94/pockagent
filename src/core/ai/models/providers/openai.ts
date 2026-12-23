import { createOpenAI, openai as openaiSdk } from '@ai-sdk/openai'
import type { LanguageModelV4CallOptions } from '@ai-sdk/provider'
import { wrapLanguageModel } from 'ai'
import { MAX_TRANSCRIBE_BYTES, TRANSCRIPTION_MODEL, TRANSCRIPTION_PRICE } from '@shared/audio'

/** OpenAI's model that transcribes as you speak (12.25). */
const LIVE_TRANSCRIPTION_MODEL = 'gpt-live-transcribe'

import { strictSchema } from '@shared/structured'
import type { ProviderLogo } from '@shared/types'
import { withProviderOptions } from '../../show-thinking'
import type { ApiKeyProvider } from '../definition'
import { chatModels } from '../model-lists'
import { openAIRealtimeSpeech, REALTIME_SPEECH_MODEL } from './openai-realtime-speech'
import { getJson } from './http'
import { BLACK_AND_WHITE, brandMark } from './logo'

/** OpenAI's blossom, from Lobe Icons (MIT), black or white as OpenAI's own files are (13.8). */
export const OPENAI_LOGO: ProviderLogo = {
  brand: brandMark(
    'M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z',
    BLACK_AND_WHITE,
  ),
}

/** OpenAI's list includes audio, image, embedding and dated snapshot models; keep chat models. */
const CHAT = /^(gpt-\d|o\d|chatgpt-)/
const SKIP =
  /(audio|realtime|transcribe|tts|image|search|embedding|instruct|moderation|codex|deep-research|-\d{4}-\d{2}-\d{2}$|-\d{4}$)/
export const isOpenAIChatModel = (id: string): boolean => CHAT.test(id) && !SKIP.test(id)

/**
 * The AI SDK asks OpenAI for strict structured output, which refuses the whole request for a schema
 * that leaves a field optional or allows others (strictSchema). A reply shape's fields always make
 * a strict one; a schema you wrote yourself goes non-strict instead: still JSON, held to it less tightly.
 */
export function strictWhenItCan(params: LanguageModelV4CallOptions): LanguageModelV4CallOptions {
  const format = params.responseFormat
  if (format?.type !== 'json' || !format.schema || strictSchema(format.schema)) return params
  const own = params.providerOptions?.openai ?? {}
  return { ...params, providerOptions: { ...params.providerOptions, openai: { ...own, strictJsonSchema: false } } }
}

export const openai: ApiKeyProvider = {
  id: 'openai',
  name: 'OpenAI',
  logo: OPENAI_LOGO,
  auth: 'api-key',
  billing: 'per-token',
  keyUrl: 'https://platform.openai.com/api-keys',
  warmUrl: 'https://api.openai.com/v1/models',
  billingUrl: 'https://platform.openai.com/settings/organization/billing/overview',
  keyPlaceholder: 'sk-…',
  catalogueId: 'openai',
  readsPdf: true,
  // The Responses API's own search, $10 per 1,000 calls: https://developers.openai.com/api/docs/pricing.
  webSearch: {
    tools: () => ({ web_search: openaiSdk.tools.webSearch({}) }),
    price: () => 0.01,
  },
  async listModels(key) {
    const body = (await getJson('https://api.openai.com/v1/models', {
      Authorization: `Bearer ${key}`,
    })) as { data: { id: string; created: number }[] }
    return chatModels('openai', body.data, isOpenAIChatModel)
  },
  languageModel: (key, modelId, fetch) =>
    wrapLanguageModel({
      model: createOpenAI({ apiKey: key, fetch })(modelId),
      middleware: { specificationVersion: 'v4', transformParams: async ({ params }) => strictWhenItCan(params) },
    }),
  // A reasoning summary, which the AI SDK asks for only with a level. Not at Off, which has none.
  showThinking: (params) =>
    params.reasoning === 'none' ? params : withProviderOptions(params, 'openai', { reasoningSummary: 'detailed' }),
  // Words as you speak (12.25), over the Realtime API's WebSocket: 1.7 cents a minute, nearly four
  // times gpt-transcribe's (OpenAI's price page, checked 16 December 2026).
  liveTranscription: {
    modelId: LIVE_TRANSCRIPTION_MODEL,
    price: { input: 0, output: 0, audioMinute: 0.017 },
    model: (key) => createOpenAI({ apiKey: key }).transcription(LIVE_TRANSCRIPTION_MODEL),
  },
  // Reading replies aloud (12.25), on the Realtime API since gpt-4o-mini-tts shuts down on 6 January
  // 2027. Its audio is $20 per million tokens; at the 1,200 tokens a minute OpenAI's Realtime models
  // have spoken, about 2.4 cents a minute, plus a little for the text (an estimate: it isn't stated).
  speech: {
    modelId: REALTIME_SPEECH_MODEL,
    price: { input: 0, output: 0, audioMinute: 0.024 },
    model: (key) => openAIRealtimeSpeech(key),
  },
  // Pictures (14.6): GPT Image 2.6 Flare, Sunburst's price but quicker, at medium quality. Billed by
  // the token: $5 a million for the prompt, $30 for the picture's (OpenAI's price page, checked 23
  // December 2026), which comes to a few cents a picture.
  images: {
    modelId: 'gpt-image-2.6-flare',
    name: 'GPT Image 2.6',
    price: { input: 5, output: 30, cacheRead: 1.25 },
    options: { openai: { quality: 'medium' } },
    model: (key) => createOpenAI({ apiKey: key }).image('gpt-image-2.6-flare'),
  },
  // Embeddings (14.8): text-embedding-3-small, $0.02 a million tokens (models.dev, 23 December
  // 2026), asked for 512 numbers rather than its 1,536. It was trained so its first numbers carry
  // the most, and OpenAI's own tests lose little at 512, for a third of the room.
  embeddings: {
    modelId: 'text-embedding-3-small',
    name: 'text-embedding-3-small',
    price: { input: 0.02, output: 0 },
    dimensions: 512,
    model: (key) => createOpenAI({ apiKey: key }).embeddingModel('text-embedding-3-small'),
  },
  transcription: {
    modelId: TRANSCRIPTION_MODEL,
    price: TRANSCRIPTION_PRICE,
    maxBytes: MAX_TRANSCRIBE_BYTES,
    model: (key, fetch) => createOpenAI({ apiKey: key, fetch }).transcription(TRANSCRIPTION_MODEL),
  },
  // The AI SDK sends replies to the Responses API, and this is its counting endpoint:
  // https://developers.openai.com/api/reference/resources/responses/subresources/input_tokens
  tokenCounter: {
    url: (replyUrl) => `${replyUrl}/input_tokens`,
    fields: [
      'model',
      'input',
      'instructions',
      'tools',
      'tool_choice',
      'parallel_tool_calls',
      'reasoning',
      'text',
      'truncation',
    ],
    read: (response) => (response as { input_tokens: number }).input_tokens,
  },
}
