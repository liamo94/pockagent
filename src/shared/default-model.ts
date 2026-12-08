import { sameModel } from './model-ref'
import { costTier } from './pricing'
import type { ModelInfo, ModelRef } from './types'

/** A small model's name, as whole words: `gemini` isn't a `mini`. */
const isSmall = (id: string): boolean => /(^|[-/.])(haiku|mini|nano|lite)([-.:]|$)/.test(id)

/**
 * Pro-tier models cost many times more, so you only get one by picking it yourself. Goes by
 * price when the catalogue knows it, otherwise by name (e.g. gpt-5.5-pro, before models.dev lists it).
 */
const isVeryExpensive = (m: ModelInfo): boolean =>
  m.price ? costTier(m.price) === 'Very expensive' : /-pro(-|$)/.test(m.modelId)

/**
 * A sensible default chat model: Sonnet through Claude Code if it's connected (your plan
 * already pays for it), then the newest full-size Claude Sonnet or GPT on an API key, then
 * Gemini's newest Flash, then Claude Sonnet through OpenRouter. Never a Pro-tier model, unless
 * that's all there is, and a model on this Mac (Ollama, LM Studio) only when nothing else is.
 */
export function pickDefaultModel(all: ModelInfo[]): ModelRef | null {
  // A model on this Mac only when nothing else is connected: they're smaller and slower.
  const remote = all.filter((m) => m.billing !== 'local')
  if (remote.length > 0 && remote.length < all.length) return pickDefaultModel(remote)
  const affordable = all.filter((m) => !isVeryExpensive(m))
  const models = affordable.length > 0 ? affordable : all
  const prefer = [
    (m: ModelInfo) => m.providerId === 'claude-code' && m.modelId === 'sonnet',
    (m: ModelInfo) => m.providerId === 'anthropic' && m.modelId.includes('sonnet'),
    (m: ModelInfo) => m.providerId === 'openai' && m.modelId.startsWith('gpt-') && !isSmall(m.modelId),
    (m: ModelInfo) => m.providerId === 'gemini' && /-flash(-preview)?$/.test(m.modelId),
    (m: ModelInfo) => m.providerId === 'openrouter' && /^anthropic\/claude-(.*-)?sonnet/.test(m.modelId),
    (m: ModelInfo) => !isSmall(m.modelId),
    () => true,
  ]
  for (const test of prefer) {
    const found = models.find(test)
    if (found) return { providerId: found.providerId, modelId: found.modelId }
  }
  return null
}

/**
 * The model to use after switching to a provider (given its models): the one you used last
 * with it, then your default if it's from there, then its best model. Never a Pro-tier model
 * you'd have to have picked by hand, so switching can't quietly get expensive.
 */
export function pickModelForProvider(
  models: ModelInfo[],
  recentlyUsed: ModelRef[],
  defaultModel: ModelRef | null,
): ModelRef | null {
  const find = (ref: ModelRef | null | undefined): ModelInfo | undefined => models.find((m) => sameModel(m, ref))
  const affordable = (m: ModelInfo | undefined): m is ModelInfo => !!m && !isVeryExpensive(m)
  const lastUsed = recentlyUsed.map(find).find(affordable)
  const chosen = lastUsed ?? (affordable(find(defaultModel)) ? find(defaultModel) : undefined)
  if (chosen) return { providerId: chosen.providerId, modelId: chosen.modelId }
  return pickDefaultModel(models)
}
