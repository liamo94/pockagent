import { createOpenAI, openai as openaiSdk } from '@ai-sdk/openai'
import type { LanguageModelV4CallOptions } from '@ai-sdk/provider'
import { wrapLanguageModel } from 'ai'
import { MAX_TRANSCRIBE_BYTES, TRANSCRIPTION_MODEL, TRANSCRIPTION_PRICE } from '@shared/audio'
import { strictSchema } from '@shared/structured'
import { withProviderOptions } from '../../show-thinking'
import type { ApiKeyProvider } from '../definition'
import { chatModels } from '../model-lists'
import { getJson } from './http'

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
  auth: 'api-key',
  billing: 'per-token',
  keyUrl: 'https://platform.openai.com/api-keys',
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
