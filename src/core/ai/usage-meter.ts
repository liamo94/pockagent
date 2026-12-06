import type { LanguageModelV4, LanguageModelV4CallOptions, LanguageModelV4StreamPart } from '@ai-sdk/provider'
import { wrapLanguageModel } from 'ai'
import type { ModelPrice, ModelRef, RequestLabel, UsageEntry } from '@shared/types'
import { estimateRequest, estimateTextTokens } from './context/estimate-tokens'
import { fromProviderUsage, withPrice } from './usage'

/**
 * The usage meter: every model call's tokens and cost, logged for good, so spending can be added
 * up by day and model. A chat's messages only keep the usage of the replies and summaries still in
 * it, and titles keep none. This sees every call, because it's middleware on every model
 * ProviderRegistry hands out, like the request recorder, but always on and keeping only numbers.
 * See docs/concepts/tokens-and-cost.md.
 */

export type LogUsage = (entry: UsageEntry) => void

/** The model, logging each call's usage under `label`. */
export function meterUsage(
  model: LanguageModelV4,
  info: { ref: ModelRef; label: RequestLabel; price?: ModelPrice },
  log: LogUsage,
  now: () => number = Date.now,
): LanguageModelV4 {
  const entry = (usage: UsageEntry['usage']): UsageEntry => ({
    at: now(),
    chatId: info.label.chatId,
    kind: info.label.kind,
    model: info.ref,
    usage: withPrice(usage, info.price),
  })
  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: 'v4',
      wrapStream: async ({ doStream, params }) => {
        const result = await doStream()
        let written = ''
        let logged = false
        const meter = new TransformStream<LanguageModelV4StreamPart, LanguageModelV4StreamPart>({
          transform: (part, controller) => {
            if (part.type === 'text-delta' || part.type === 'reasoning-delta') written += part.delta
            else if (part.type === 'finish') {
              logged = true
              log(entry(fromProviderUsage(part.usage, part.providerMetadata)))
            }
            controller.enqueue(part)
          },
          // Stopped or broken off before the provider counted it, but after words arrived, so it
          // was charged: log a guess, as the reply's own usage does (estimateUsage in usage.ts).
          cancel: () => {
            if (!logged && written) log(entry(guess(params, written)))
          },
          flush: () => {
            if (!logged && written) log(entry(guess(params, written)))
          },
        })
        return { ...result, stream: result.stream.pipeThrough(meter) }
      },
      wrapGenerate: async ({ doGenerate }) => {
        const result = await doGenerate()
        log(entry(fromProviderUsage(result.usage, result.providerMetadata)))
        return result
      },
    },
  })
}

function guess(params: LanguageModelV4CallOptions, written: string): UsageEntry['usage'] {
  return {
    inputTokens: estimateRequest(params.prompt, params.tools),
    outputTokens: estimateTextTokens(written),
    estimated: true,
  }
}
