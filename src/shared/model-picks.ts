import { seesImages } from './capabilities'
import { sameModel } from './model-ref'
import type { ModelInfo, ModelRef } from './types'

/**
 * Picking a model for a side job: the cheap one for titles and summaries, and one that sees to
 * describe an image. In shared/ so the UI can ask too: Describe only shows when there's a model
 * to do it (12.10).
 */

/**
 * Names that mark a provider's small, cheap models, best first. Whole words, so `gemini` isn't a
 * `mini` and neither is `minimax`. SpaceXSI's cheap ones are its `fast` models, else one that doesn't
 * think (`non-reasoning`), which a title doesn't need (12.9).
 */
const SMALL = ['haiku', 'flash-lite', 'mini', 'nano', 'flash', 'fast', 'non-reasoning'].map(
  (word) => new RegExp(`(^|[-/.])${word}([-.:]|$)`),
)

/** A model's price per million tokens, input and output together; Infinity when unknown. */
const priceOf = (m: ModelInfo): number => (m.price ? m.price.input + m.price.output : Infinity)

const isSmall = (m: ModelInfo): boolean => SMALL.some((word) => word.test(m.modelId))

/**
 * The cheapest model from the same provider, for side jobs like titles and summaries: of its small
 * models with a price, the one that costs least, and the newest on a tie (lists are newest first,
 * and the sort keeps their order). With no prices, the first small model by name, best name first.
 * Not for a model on this Mac: another one would have to be loaded into memory beside it, which
 * takes longer than the job, so the chat's own model does it.
 */
export function pickSmallModel(models: ModelInfo[], chatModel: ModelRef): ModelRef {
  if (models.find((m) => sameModel(m, chatModel))?.billing === 'local') return chatModel
  const sameProvider = models.filter((m) => m.providerId === chatModel.providerId && !m.modelId.endsWith(':free'))
  const [cheapest] = sameProvider.filter((m) => isSmall(m) && m.price).sort((a, b) => priceOf(a) - priceOf(b))
  const small = cheapest ?? SMALL.map((word) => sameProvider.find((m) => word.test(m.modelId))).find(Boolean)
  return small ? { providerId: small.providerId, modelId: small.modelId } : chatModel
}

/**
 * A model to describe an image for a model that can't see (context/describe-image.ts): the small
 * model beside each of `preferred` (your model for new chats, then the chat's) if it sees, or that
 * model itself, else the cheapest that sees of any connected provider: a small one, or the lowest
 * price. Never a local model or a free one, as with pickSmallModel. Null when none can.
 */
export function pickDescriber(models: ModelInfo[], preferred: (ModelRef | null)[]): ModelRef | null {
  const info = (ref: ModelRef): ModelInfo | undefined => models.find((m) => sameModel(m, ref))
  const sees = (ref: ModelRef): boolean => {
    const found = info(ref)
    return !!found && seesImages(found)
  }
  for (const ref of preferred) {
    if (!ref) continue
    const small = pickSmallModel(models, ref)
    if (sees(small)) return small
    if (sees(ref)) return ref
  }
  // The cheapest that sees: a small one first, then by price, an unknown price last.
  const small = (m: ModelInfo): number => (isSmall(m) ? 0 : 1)
  const [found] = models
    .filter((m) => m.billing !== 'local' && !m.modelId.endsWith(':free') && seesImages(m))
    .sort((a, b) => small(a) - small(b) || priceOf(a) - priceOf(b) || 0)
  return found ? { providerId: found.providerId, modelId: found.modelId } : null
}
