import type { ModelInfo, ModelRef } from './types'

/** Whether two refs name the same model. False when either is missing. */
export const sameModel = (a: ModelRef | null | undefined, b: ModelRef | null | undefined): boolean =>
  !!a && !!b && a.providerId === b.providerId && a.modelId === b.modelId

/** A model's name from the list, or its ID if it isn't there. "No model" for none. */
export function modelName(models: ModelInfo[], ref: ModelRef | null | undefined): string {
  if (!ref) return 'No model'
  return models.find((m) => sameModel(m, ref))?.name ?? ref.modelId
}
