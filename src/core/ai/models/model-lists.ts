import type { ModelInfo, ModelRef, ProviderId } from '@shared/types'

/** What a provider's model list endpoint gives us, before filtering. */
export interface RawModel {
  id: string
  name?: string
  created: number
}

/** OpenAI's list includes audio, image, embedding and dated snapshot models; keep chat models. */
const OPENAI_CHAT = /^(gpt-\d|o\d|chatgpt-)/
const OPENAI_SKIP =
  /(audio|realtime|transcribe|tts|image|search|embedding|instruct|moderation|codex|deep-research|-\d{4}-\d{2}-\d{2}$|-\d{4}$)/

export function chatModels(providerId: ProviderId, raw: RawModel[]): ModelInfo[] {
  const kept =
    providerId === 'openai'
      ? raw.filter((m) => OPENAI_CHAT.test(m.id) && !OPENAI_SKIP.test(m.id))
      : raw.filter((m) => m.id.startsWith('claude-'))
  return kept
    .sort((a, b) => b.created - a.created || a.id.localeCompare(b.id))
    .map((m) => ({ providerId, modelId: m.id, name: m.name ?? prettyName(m.id) }))
}

/** "gpt-5.1-mini" → "GPT-5.1 Mini" */
export function prettyName(id: string): string {
  return id
    .split('-')
    .map((part, i) => {
      if (i === 0 && part === 'gpt') return 'GPT'
      if (i === 0 && part === 'chatgpt') return 'ChatGPT'
      if (/^o\d/.test(part)) return part
      return part.charAt(0).toUpperCase() + part.slice(1)
    })
    .join(' ')
    .replace(/^GPT /, 'GPT-')
}

/** The cheapest model from the same provider, for writing chat titles. */
export function pickTitleModel(models: ModelInfo[], chatModel: ModelRef): ModelRef {
  const sameProvider = models.filter((m) => m.providerId === chatModel.providerId)
  const small =
    sameProvider.find((m) => m.modelId.includes('haiku')) ??
    sameProvider.find((m) => m.modelId.includes('mini')) ??
    sameProvider.find((m) => m.modelId.includes('nano'))
  return small ? { providerId: small.providerId, modelId: small.modelId } : chatModel
}
