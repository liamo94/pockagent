import { sameModel } from '@shared/model-ref'
import type { ModelInfo, ModelRef, ProviderId } from '@shared/types'

/** What a provider's model list endpoint gives us, before filtering. */
export interface RawModel {
  id: string
  name?: string
  created: number
}

/** Sorts a provider's models newest first, keeping the ones `keep` accepts. */
export function chatModels(providerId: ProviderId, raw: RawModel[], keep: (id: string) => boolean): ModelInfo[] {
  return raw
    .filter((m) => keep(m.id))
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

/**
 * Names that mark a provider's small, cheap models, best first. Whole words, so `gemini` isn't a
 * `mini` and neither is `minimax`.
 */
const SMALL = ['haiku', 'flash-lite', 'mini', 'nano', 'flash'].map((word) => new RegExp(`(^|[-/.])${word}([-.:]|$)`))

/**
 * The cheapest model from the same provider, for side jobs like titles and summaries. Not for a
 * model on this Mac: another one would have to be loaded into memory beside it, which takes
 * longer than the job, so the chat's own model does it.
 */
export function pickSmallModel(models: ModelInfo[], chatModel: ModelRef): ModelRef {
  if (models.find((m) => sameModel(m, chatModel))?.billing === 'local') return chatModel
  const sameProvider = models.filter((m) => m.providerId === chatModel.providerId && !m.modelId.endsWith(':free'))
  const small = SMALL.map((word) => sameProvider.find((m) => word.test(m.modelId))).find(Boolean)
  return small ? { providerId: small.providerId, modelId: small.modelId } : chatModel
}
