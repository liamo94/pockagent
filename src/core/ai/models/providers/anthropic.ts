import { createAnthropic } from '@ai-sdk/anthropic'
import { SHOW_THINKING } from '../../harness/claude-code/model'
import { atDefault, withProviderOptions } from '../../show-thinking'
import type { ApiKeyProvider } from '../definition'
import { chatModels } from '../model-lists'
import { getJson } from './http'

/**
 * Whether a Claude model thinks when the request doesn't say (7.18): Opus 4.7 and every model after
 * it decide for themselves (adaptive thinking), but send the thought empty unless asked for a
 * summary. Older ones think only when asked. `modelId` is Anthropic's (`claude-haiku-5-5`) or
 * OpenRouter's (`anthropic/claude-haiku-5.5`); a date after it is ignored.
 */
export function thinksByDefault(modelId: string): boolean {
  const version = /claude-[a-z]+-(\d+)(?:[.-](\d))?(?!\d)/.exec(modelId)
  return !!version && Number(version[1]) + Number(version[2] ?? 0) / 10 >= 4.7
}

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
  // At a level the AI SDK already asks for the summary. At Default it sends no `thinking`, so a
  // model that thinks anyway sends its thought empty: ask for the same adaptive thinking, shown.
  showThinking: (params, modelId) =>
    atDefault(params) && thinksByDefault(modelId)
      ? withProviderOptions(params, 'anthropic', { thinking: SHOW_THINKING })
      : params,
  // https://platform.claude.com/docs/en/build-with-claude/token-counting
  tokenCounter: {
    url: (replyUrl) => `${replyUrl}/count_tokens`,
    fields: ['model', 'messages', 'system', 'tools', 'tool_choice', 'thinking', 'output_config'],
    read: (response) => (response as { input_tokens: number }).input_tokens,
  },
}
