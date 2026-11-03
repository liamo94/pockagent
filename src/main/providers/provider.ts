import { createAnthropic } from '@ai-sdk/anthropic'
import { createOpenAI } from '@ai-sdk/openai'
import { APICallError, type LanguageModel } from 'ai'
import type { KeyProviderId, ModelInfo } from '@shared/types'
import { chatModels, type RawModel } from './models'

/**
 * A provider you reach with your own API key, through the AI SDK. Claude Code is the other kind
 * (see claude-code.ts): it has no key, but hands back the same AI SDK LanguageModel.
 */
export interface Provider {
  id: KeyProviderId
  name: string
  keyUrl: string
  keyPlaceholder: string
  /** Lists chat models. Also how a new key gets tested: a bad key throws. */
  listModels(key: string): Promise<ModelInfo[]>
  model(key: string, modelId: string): LanguageModel
}

async function getJson(url: string, headers: Record<string, string>): Promise<unknown> {
  const response = await fetch(url, { headers })
  if (!response.ok) {
    throw new APICallError({
      message: `${response.status} ${response.statusText}`,
      url,
      requestBodyValues: {},
      statusCode: response.status,
      responseBody: await response.text(),
    })
  }
  return response.json()
}

const anthropic: Provider = {
  id: 'anthropic',
  name: 'Anthropic',
  keyUrl: 'https://console.anthropic.com/settings/keys',
  keyPlaceholder: 'sk-ant-…',
  async listModels(key) {
    const body = (await getJson('https://api.anthropic.com/v1/models?limit=100', {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    })) as { data: { id: string; display_name: string; created_at: string }[] }
    const raw: RawModel[] = body.data.map((m) => ({
      id: m.id,
      name: m.display_name,
      created: Date.parse(m.created_at),
    }))
    return chatModels('anthropic', raw)
  },
  model: (key, modelId) => createAnthropic({ apiKey: key })(modelId),
}

const openai: Provider = {
  id: 'openai',
  name: 'OpenAI',
  keyUrl: 'https://platform.openai.com/api-keys',
  keyPlaceholder: 'sk-…',
  async listModels(key) {
    const body = (await getJson('https://api.openai.com/v1/models', {
      Authorization: `Bearer ${key}`,
    })) as { data: { id: string; created: number }[] }
    return chatModels('openai', body.data)
  },
  model: (key, modelId) => createOpenAI({ apiKey: key })(modelId),
}

export const PROVIDERS: Record<KeyProviderId, Provider> = { anthropic, openai }

/** A short, readable reason for a failed request. */
export function describeError(error: unknown): string {
  if (error instanceof Error && error.name === 'AbortError') return 'Stopped.'
  if (APICallError.isInstance(error)) {
    switch (error.statusCode) {
      case 401:
      case 403:
        return 'The provider rejected this API key. Check it in Settings.'
      case 404:
        return 'This model isn’t available for your key.'
      case 429:
        return 'Rate limited by the provider. Wait a moment and retry.'
      case 529:
      case 503:
        return 'The provider is overloaded right now. Try again shortly.'
    }
    if (!error.statusCode) return 'Couldn’t reach the provider. Check your connection.'
  }
  const message = error instanceof Error ? error.message : String(error)
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|network/i.test(message)) {
    return 'Couldn’t reach the provider. Check your connection.'
  }
  return message
}
