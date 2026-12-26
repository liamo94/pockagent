import { compactionRange } from '@shared/compaction'
import { messageText } from '@shared/message-parts'
import type { Message, ModelLimits } from '@shared/types'
import type { ModelContext } from './build-context'
import { roomToSend } from './context-window'
import { estimateTokens } from './estimate-tokens'

/**
 * Compaction: when a chat gets too long for its model, its older messages are replaced with a
 * summary. The messages stay saved and on screen; the model is sent the summary instead. See
 * docs/concepts/compaction.md.
 */

/**
 * Compact before a request once the estimate passes this share of the room. Below 1 because the
 * estimate can run low, for code especially, and a summary costs less than a failed request.
 */
export const COMPACT_AT = 0.9

export function shouldCompact(tokens: number, limits: ModelLimits): boolean {
  return tokens >= roomToSend(limits) * COMPACT_AT
}

export interface CompactionPlan {
  /** The messages to summarise. */
  turns: Message[]
  /** The summary before them, to fold in. */
  previous: string | undefined
  /** The summary goes just before this message: your latest one. */
  before: Message
}

/**
 * What to summarise: everything before your latest message, back to the last summary. Your latest
 * message and the reply to it stay as they are, so the model still has the exact words it's
 * answering. Null when there's nothing older to summarise.
 */
export function planCompaction(messages: Message[]): CompactionPlan | null {
  // The rule is in shared/ because the UI uses it too, to offer Compact.
  const range = compactionRange(messages)
  if (!range) return null
  const summary = messages[range.from - 1]
  return {
    turns: messages.slice(range.from, range.to).filter((m) => m.role !== 'summary'),
    previous: summary ? messageText(summary) : undefined,
    before: messages[range.to]!,
  }
}

/**
 * The fallback when no summary can be written: leave out the oldest messages until the rest fits.
 * `keep` is where your latest message is in `context.messages`: it and everything after (a reply
 * being continued, or this reply's steps so far) always stay. What's sent starts with one of yours,
 * so a tool result is never sent without the call it answers.
 *
 * `tokens` is the context's size as it was measured, which can start from the provider's count:
 * the estimate runs low for code, so each part's estimate is scaled up by as much.
 */
export function dropOldest(
  context: ModelContext,
  limits: ModelLimits,
  { keep, tokens, fixed = 0 }: { keep: number; tokens?: number; fixed?: number },
): { context: ModelContext; dropped: number } {
  const room = roomToSend(limits) * COMPACT_AT
  // `fixed`: what goes with every request whatever's left out, the tools' definitions.
  const estimate = estimateTokens(context) + fixed
  const scale = tokens && estimate > 0 ? Math.max(1, tokens / estimate) : 1
  const size = (from: number): number =>
    (estimateTokens({ ...context, messages: context.messages.slice(from) }) + fixed) * scale
  let from = 0
  while (from < keep && size(from) > room) {
    from++
    while (from < keep && context.messages[from]!.role !== 'user') from++
  }
  return { context: { ...context, messages: context.messages.slice(from) }, dropped: from }
}

/**
 * The size of a conversation partway through a reply, before its next step: the last model call's
 * input as the provider counted it, plus an estimate of what's been added since (that call's reply,
 * its tools' results, your messages between steps). An estimate throughout when there's no count,
 * with `toolTokens` for the tools' definitions, which a count has already.
 */
export function sizeBetweenSteps(context: ModelContext, counted: CountedInput | null, toolTokens = 0): number {
  if (!counted) return estimateTokens(context) + toolTokens
  const added = context.messages.slice(counted.through)
  return counted.tokens + (added.length > 0 ? estimateTokens({ instructions: undefined, messages: added }) : 0)
}

/** A model call's input as the provider counted it, and how many of the conversation's messages it was sent. */
export interface CountedInput {
  tokens: number
  through: number
}
