import type { ContextSize, ModelLimits } from '@shared/types'

/**
 * How full a chat is: its estimated size against the room the model has for it. See
 * docs/concepts/tokens-and-cost.md.
 */

/** From this share of the room, the UI warns that the chat is getting full. */
export const NEAR_LIMIT = 0.8

/** The most one request can send. */
export function roomToSend({ context, input, output }: ModelLimits): number {
  if (input) return input
  // The reply has to fit in the window too, and the AI SDK asks Anthropic for the model's longest
  // reply (max_tokens) by default, so that much is kept free.
  const room = context - (output ?? 0)
  return room > 0 ? room : context
}

export function measureContext(tokens: number, limits: ModelLimits): ContextSize {
  const limit = roomToSend(limits)
  const share = tokens / limit
  return { tokens, limit, level: share >= 1 ? 'over' : share >= NEAR_LIMIT ? 'near' : 'ok' }
}
