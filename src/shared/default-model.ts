import { costTier } from './pricing'
import type { ModelInfo, ModelRef } from './types'

const isSmall = (id: string): boolean => /(haiku|mini|nano)/.test(id)

/**
 * A sensible default chat model: Sonnet through Claude Code if it's connected (your plan
 * already pays for it), then the newest full-size Claude Sonnet or GPT on an API key.
 */
export function pickDefaultModel(models: ModelInfo[]): ModelRef | null {
  const prefer = [
    (m: ModelInfo) => m.providerId === 'claude-code' && m.modelId === 'sonnet',
    (m: ModelInfo) => m.providerId === 'anthropic' && m.modelId.includes('sonnet'),
    (m: ModelInfo) => m.providerId === 'openai' && m.modelId.startsWith('gpt-') && !isSmall(m.modelId),
    (m: ModelInfo) => !isSmall(m.modelId),
    () => true,
  ]
  for (const test of prefer) {
    const found = models.find(test)
    if (found) return { providerId: found.providerId, modelId: found.modelId }
  }
  return null
}

const same = (a: ModelRef, b: ModelRef | null | undefined): boolean =>
  !!b && a.providerId === b.providerId && a.modelId === b.modelId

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
  const find = (ref: ModelRef | null | undefined): ModelInfo | undefined => models.find((m) => same(m, ref))
  const affordable = (m: ModelInfo | undefined): m is ModelInfo =>
    !!m && !(m.price && costTier(m.price) === 'Very expensive')
  const lastUsed = recentlyUsed.map(find).find(affordable)
  const chosen = lastUsed ?? (affordable(find(defaultModel)) ? find(defaultModel) : undefined)
  if (chosen) return { providerId: chosen.providerId, modelId: chosen.modelId }
  return pickDefaultModel(models)
}
