import type { JSONObject, LanguageModelV4, LanguageModelV4CallOptions } from '@ai-sdk/provider'
import { wrapLanguageModel } from 'ai'
import type { RequestLabel } from '@shared/types'

/**
 * Showing a model's thinking: a provider sends its model's thinking only when asked, and each asks
 * differently (ProviderDefinition.showThinking). Chat replies ask, at every level, Default
 * included; titles, summaries and recaps don't, since nothing shows their thinking. That's 7.14's
 * rule for Claude Code, and since 7.18 every provider's. See docs/concepts/reasoning.md.
 *
 * It's middleware outside the recorder, like the cache breakpoints, so Sent shows what was asked.
 */

/**
 * Only replies in the chat, whose thinking you see. A replay rebuilds one. A side question (/btw)
 * asks as the reply did, though nothing shows it: a change to the thinking settings would miss the
 * cache of the chat's messages.
 */
const SHOWN: RequestLabel['kind'][] = ['reply', 'continue', 'replay', 'btw']

export const showsThinking = (label: RequestLabel): boolean => SHOWN.includes(label.kind)

/** The level a call asks for: undefined and 'provider-default' both leave it to the provider. */
export const atDefault = (params: LanguageModelV4CallOptions): boolean =>
  !params.reasoning || params.reasoning === 'provider-default'

/** The model, asking for its thinking on each call made for `label` that shows it. */
export function withThinkingShown(
  model: LanguageModelV4,
  label: RequestLabel,
  ask: (params: LanguageModelV4CallOptions) => LanguageModelV4CallOptions,
): LanguageModelV4 {
  if (!showsThinking(label)) return model
  return wrapLanguageModel({
    model,
    middleware: { specificationVersion: 'v4', transformParams: async ({ params }) => ask(params) },
  })
}

/** `params` with `options` added to the provider's own options (`providerOptions[provider]`). */
export function withProviderOptions(
  params: LanguageModelV4CallOptions,
  provider: string,
  options: JSONObject,
): LanguageModelV4CallOptions {
  const own = params.providerOptions?.[provider] ?? {}
  return { ...params, providerOptions: { ...params.providerOptions, [provider]: { ...own, ...options } } }
}
