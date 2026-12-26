import { latestSummary } from '@shared/compaction'
import { sameModel } from '@shared/model-ref'
import type { Message, ModelRef } from '@shared/types'
import type { ModelContext } from './build-context'
import { estimateTokens } from './estimate-tokens'

/**
 * A chat's size, in tokens, for the bar above the composer and for compaction. The estimate
 * (estimate-tokens.ts) drifts as a chat grows: code and other languages run more tokens a character
 * than it guesses, and every turn adds to the error. But every reply's last model call was counted
 * exactly by the provider (`TokenUsage.contextTokens`). So the size starts from that count, and only
 * what's been added since is estimated: the reply's own words and anything after it. See
 * docs/concepts/tokens-and-cost.md.
 */

export interface ChatSize {
  tokens: number
  /** Starts from the provider's count, rather than being estimated throughout. */
  counted: boolean
}

/**
 * The newest reply the provider counted, as an index into `messages`, or -1. Only one written after
 * the latest summary, which changed what's sent, and from the chat's model: another model's
 * tokenizer counts differently.
 */
export function countedReply(messages: Message[], model: ModelRef): number {
  const from = latestSummary(messages)
  const summary = messages[from]
  const index = messages.findLastIndex(
    (m) =>
      m.role === 'assistant' &&
      m.status === 'complete' &&
      !!m.usage?.contextTokens &&
      !m.usage.estimated &&
      sameModel(m.model, model),
  )
  // Compact saves the summary above your latest message, so the reply below that can be older than
  // the summary, and was sent everything the summary replaced.
  const after = index > from && (!summary || messages[index]!.createdAt > summary.createdAt)
  return after ? index : -1
}

export async function chatSize(input: {
  messages: Message[]
  /** What the next request sends. */
  context: ModelContext
  /** Builds the context of some of the messages, as for the whole chat. */
  contextOf: (messages: Message[]) => Promise<ModelContext>
  model: ModelRef
  /** False for a harness: its count includes its own prompt and how it wraps the chat. */
  countsChat: boolean
  /**
   * What the tools' definitions add (estimateToolTokens), sent with every request. A provider's
   * count has them already, so they're added only to an estimate.
   */
  toolTokens?: number
}): Promise<ChatSize> {
  const estimate = estimateTokens(input.context)
  const index = input.countsChat ? countedReply(input.messages, input.model) : -1
  if (index < 0) return { tokens: estimate + (input.toolTokens ?? 0), counted: false }

  // The reply's last call was sent everything up to the reply, and the reply's earlier steps: all
  // of it but its final words. Both estimates use today's system prompt, so an edit to it since
  // shows from the next reply's count.
  const seen = await input.contextOf(input.messages.slice(0, index + 1))
  if (seen.messages.at(-1)?.role === 'assistant') seen.messages.pop()
  const added = Math.max(0, estimate - estimateTokens(seen))
  return { tokens: input.messages[index]!.usage!.contextTokens! + added, counted: true }
}
