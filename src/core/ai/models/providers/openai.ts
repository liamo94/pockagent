import { createOpenAI } from '@ai-sdk/openai'
import type { ApiKeyProvider } from '../definition'
import { chatModels } from '../model-lists'
import { getJson } from './http'

/** OpenAI's list includes audio, image, embedding and dated snapshot models; keep chat models. */
const CHAT = /^(gpt-\d|o\d|chatgpt-)/
const SKIP =
  /(audio|realtime|transcribe|tts|image|search|embedding|instruct|moderation|codex|deep-research|-\d{4}-\d{2}-\d{2}$|-\d{4}$)/
export const isOpenAIChatModel = (id: string): boolean => CHAT.test(id) && !SKIP.test(id)

export const openai: ApiKeyProvider = {
  id: 'openai',
  name: 'OpenAI',
  auth: 'api-key',
  billing: 'per-token',
  keyUrl: 'https://platform.openai.com/api-keys',
  billingUrl: 'https://platform.openai.com/settings/organization/billing/overview',
  keyPlaceholder: 'sk-…',
  catalogueId: 'openai',
  async listModels(key) {
    const body = (await getJson('https://api.openai.com/v1/models', {
      Authorization: `Bearer ${key}`,
    })) as { data: { id: string; created: number }[] }
    return chatModels('openai', body.data, isOpenAIChatModel)
  },
  languageModel: (key, modelId) => createOpenAI({ apiKey: key })(modelId),
}
