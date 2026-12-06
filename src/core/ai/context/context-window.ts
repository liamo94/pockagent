import { NEAR_LIMIT, roomToSend } from '@shared/token-estimate'
import type { ContextSize, ModelLimits } from '@shared/types'

/**
 * How full a chat is: its estimated size against the room the model has for it. See
 * docs/concepts/tokens-and-cost.md.
 */

// In shared/ because the composer works out how many PDF pages fit (shared/pdf.ts).
export { NEAR_LIMIT, roomToSend } from '@shared/token-estimate'

export function measureContext(tokens: number, limits: ModelLimits): ContextSize {
  const limit = roomToSend(limits)
  const share = tokens / limit
  return { tokens, limit, level: share >= 1 ? 'over' : share >= NEAR_LIMIT ? 'near' : 'ok' }
}
