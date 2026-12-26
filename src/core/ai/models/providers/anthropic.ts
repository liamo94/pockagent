import { anthropic as anthropicSdk, createAnthropic } from '@ai-sdk/anthropic'
import type { ProviderLogo } from '@shared/types'
import { SHOW_THINKING } from '../../harness/claude-code/model'
import { atDefault, withProviderOptions } from '../../show-thinking'
import type { ApiKeyProvider } from '../definition'
import { chatModels } from '../model-lists'
import { getJson } from './http'
import { BLACK_AND_WHITE, brandMark } from './logo'

/** Anthropic's mark, from Lobe Icons (MIT), black or white as Anthropic's own files are (13.8). */
const LOGO: ProviderLogo = {
  brand: brandMark(
    'M13.827 3.52h3.603L24 20h-3.603l-6.57-16.48zm-7.258 0h3.767L16.906 20h-3.674l-1.343-3.461H5.017l-1.344 3.46H0L6.57 3.522zm4.132 9.959L8.453 7.687 6.205 13.48H10.7z',
    BLACK_AND_WHITE,
  ),
}

/**
 * Whether a Claude model thinks when the request doesn't say (7.18): the Claude 5 models (Sonnet 5,
 * Opus 5, Haiku 5.5 and after) decide for themselves (adaptive thinking), but send the thought empty
 * unless asked for a summary. Opus 4.7 and 4.8 hide it the same way, but only think when asked, so
 * they aren't: asking at Default would turn their thinking on (the checkpoint review after 7.18).
 * `modelId` is Anthropic's (`claude-haiku-5-5`) or OpenRouter's (`anthropic/claude-haiku-5.5`).
 */
export function thinksByDefault(modelId: string): boolean {
  const version = /claude-[a-z]+-(\d+)/.exec(modelId)
  return !!version && Number(version[1]) >= 5
}

export const anthropic: ApiKeyProvider = {
  id: 'anthropic',
  name: 'Anthropic',
  logo: LOGO,
  auth: 'api-key',
  billing: 'per-token',
  keyUrl: 'https://console.anthropic.com/settings/keys',
  warmUrl: 'https://api.anthropic.com/v1/models',
  billingUrl: 'https://console.anthropic.com/settings/billing',
  keyPlaceholder: 'sk-ant-…',
  catalogueId: 'anthropic',
  cacheBreakpoints: true,
  cacheDiagnostics: true,
  // Pings through the whole stream: https://platform.claude.com/docs/en/build-with-claude/streaming
  keepsAlive: true,
  readsPdf: true,
  // Anthropic searches on its side and charges $10 per 1,000 searches, plus the results' tokens:
  // https://docs.anthropic.com/en/docs/about-claude/pricing. Five searches a call at most.
  webSearch: {
    tools: () => ({ web_search: anthropicSdk.tools.webSearch_20250305({ maxUses: 5 }) }),
    price: () => 0.01,
  },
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
