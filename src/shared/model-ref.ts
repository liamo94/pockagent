import type { ModelRef } from './types'

/** Whether two refs name the same model. False when either is missing. */
export const sameModel = (a: ModelRef | null | undefined, b: ModelRef | null | undefined): boolean =>
  !!a && !!b && a.providerId === b.providerId && a.modelId === b.modelId
