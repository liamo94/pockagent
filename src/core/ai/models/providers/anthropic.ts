import { createAnthropic } from '@ai-sdk/anthropic'
import type { ApiKeyProvider } from '../definition'
import { chatModels } from '../model-lists'
import { getJson } from './http'

export const anthropic: ApiKeyProvider = {
  id: 'anthropic',
  name: 'Anthropic',
  auth: 'api-key',
  billing: 'per-token',
  keyUrl: 'https://console.anthropic.com/settings/keys',
  billingUrl: 'https://console.anthropic.com/settings/billing',
  keyPlaceholder: 'sk-ant-…',
  catalogueId: 'anthropic',
  cacheBreakpoints: true,
  cacheDiagnostics: true,
  readsPdf: true,
  async listModels(key) {
    const body = (await getJson('https://api.anthropic.com/v1/models?limit=100', {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    })) as { data: { id: string; display_name: string; created_at: string }[] }
    const raw = body.data.map((m) => ({ id: m.id, name: m.display_name, created: Date.parse(m.created_at) }))
    return chatModels('anthropic', raw, (id) => id.startsWith('claude-'))
  },
  languageModel: (key, modelId, fetch) => createAnthropic({ apiKey: key, fetch })(modelId),
  // https://platform.claude.com/docs/en/build-with-claude/token-counting
  tokenCounter: {
    url: (replyUrl) => `${replyUrl}/count_tokens`,
    fields: ['model', 'messages', 'system', 'tools', 'tool_choice', 'thinking', 'output_config'],
    read: (response) => (response as { input_tokens: number }).input_tokens,
  },
}
