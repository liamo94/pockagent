import { type KeyAccounts, providerKind, providerLabel } from './accounts'
import type { ModelInfo, ModelRef, ProviderInfo } from './types'

/** Whether two refs name the same model. False when either is missing. */
export const sameModel = (a: ModelRef | null | undefined, b: ModelRef | null | undefined): boolean =>
  !!a && !!b && a.providerId === b.providerId && a.modelId === b.modelId

/**
 * A model's name from the list, or its ID if it isn't there. "No model" for none. A model on a key
 * you've removed (8.16a) takes its name from the same model on another key of that provider.
 */
export function modelName(models: ModelInfo[], ref: ModelRef | null | undefined): string {
  if (!ref) return 'No model'
  const kind = providerKind(ref.providerId)
  return (
    (
      models.find((m) => sameModel(m, ref)) ??
      models.find((m) => m.modelId === ref.modelId && providerKind(m.providerId) === kind)
    )?.name ?? ref.modelId
  )
}

/**
 * A model's name, with its provider after it when another provider you have offers a model of the
 * same name: "Opus 5.5 · Claude Code" beside "Opus 5.5 · Anthropic". Both have the same logo, so
 * the name alone doesn't say which. Otherwise just its name (modelName).
 */
export function modelNameWithProvider(
  models: ModelInfo[],
  ref: ModelRef | null | undefined,
  providers: ProviderInfo[],
  accounts: KeyAccounts,
): string {
  const name = modelName(models, ref)
  if (!ref) return name
  const shared = models.some((m) => m.providerId !== ref.providerId && m.name.toLowerCase() === name.toLowerCase())
  return shared ? `${name} · ${providerLabel(ref.providerId, providers, accounts)}` : name
}

/**
 * The model `ref` names, if a connected provider offers it now, or undefined. `models` is every
 * model they have (api.providers.models), so one you've left out of the pickers is still there (7.24).
 */
export const availableModel = (models: ModelInfo[], ref: ModelRef | null | undefined): ModelInfo | undefined =>
  models.find((m) => sameModel(m, ref))

/** How many models you can star: one for each of ⌥⌘1 to ⌥⌘9. */
export const MAX_STARRED = 9

/**
 * The starred list with `model` starred (at the end, so it takes the next number) or unstarred (the
 * ones after it move up one). Null when it's full and `model` isn't in it.
 */
export function toggleStarred(starred: readonly ModelRef[], model: ModelRef): ModelRef[] | null {
  if (starred.some((m) => sameModel(m, model))) return starred.filter((m) => !sameModel(m, model))
  if (starred.length >= MAX_STARRED) return null
  return [...starred, { providerId: model.providerId, modelId: model.modelId }]
}

/** `model`'s number among the starred, 1 to 9, or null. */
export const starNumber = (starred: readonly ModelRef[], model: ModelRef): number | null => {
  const at = starred.findIndex((m) => sameModel(m, model))
  return at < 0 ? null : at + 1
}
