import type { LanguageModelV4, LanguageModelV4StreamPart } from '@ai-sdk/provider'
import { wrapLanguageModel } from 'ai'
import type { ModelPrice, ModelRef, RequestLabel, UsageEntry } from '@shared/types'
import { estimateRequest } from './context/estimate-tokens'
import { chargedPerCall, estimateUsage, fromProviderUsage, withPrice } from './usage'

/**
 * The usage meter: every model call's tokens and cost, logged for good, so spending can be added
 * up by day and model. A chat's messages only keep the usage of the replies and summaries still in
 * it, and titles keep none. This sees every call, because it's middleware on every model
 * ProviderRegistry hands out, like the request recorder, but always on and keeping only numbers.
 * See docs/concepts/tokens-and-cost.md.
 */

export type LogUsage = (entry: UsageEntry) => void

/**
 * The model, logging each call's usage under `label`, with the web searches its provider ran
 * (9.4): calls it ran itself, or for Gemini the queries in its metadata (`searchQueries`), counted
 * the way the provider charges them (`searchesCharged`).
 */
export function meterUsage(
  model: LanguageModelV4,
  info: {
    ref: ModelRef
    label: RequestLabel
    price?: ModelPrice
    searchQueries?: (metadata: unknown) => string[]
    searchesCharged?: (calls: unknown[], queries: string[]) => number
  },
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
        // The inputs of the searches the provider ran itself.
        const searchCalls: unknown[] = []
        // Stopped or broken off before the provider counted it, but after words arrived, so it was
        // charged: log a guess, as the reply's own usage does.
        const guess = (): void => {
          if (!logged && written) log(entry(estimateUsage(estimateRequest(params.prompt, params.tools), written)))
        }
        const meter = new TransformStream<LanguageModelV4StreamPart, LanguageModelV4StreamPart>({
          transform: (part, controller) => {
            if (part.type === 'text-delta' || part.type === 'reasoning-delta') written += part.delta
            // The provider's searches; a harness's own tools (9.12, `dynamic`) aren't charged as searches.
            else if (part.type === 'tool-call' && part.providerExecuted && !part.dynamic)
              searchCalls.push(parsed(part.input))
            else if (part.type === 'finish') {
              logged = true
              const queries = info.searchQueries?.(part.providerMetadata) ?? []
              const searches = (info.searchesCharged ?? chargedPerCall)(searchCalls, queries)
              const usage = fromProviderUsage(part.usage, part.providerMetadata)
              log(entry(searches ? { ...usage, searches } : usage))
            }
            controller.enqueue(part)
          },
          cancel: guess,
          flush: guess,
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

/** A call's input as the provider sent it, JSON text, read back; as it is when it isn't JSON. */
const parsed = (input: string): unknown => {
  try {
    return JSON.parse(input)
  } catch {
    return input
  }
}
