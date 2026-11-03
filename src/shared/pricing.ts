import type { ModelPrice } from './types'

export type CostTier = 'Cheap' | 'Mid' | 'Pricey' | 'Very expensive'

/**
 * A rough label from the output price (USD per million tokens), which is what dominates a chat
 * bill. Cheap covers Haiku, mini and nano models; Very expensive is the Pro tier.
 */
export function costTier(price: ModelPrice): CostTier {
  if (price.output <= 6) return 'Cheap'
  if (price.output <= 20) return 'Mid'
  if (price.output <= 60) return 'Pricey'
  return 'Very expensive'
}

/** "$1 in · $5 out per million tokens" */
export function formatPrice(price: ModelPrice): string {
  const usd = (n: number): string => `$${n.toLocaleString('en-US', { maximumFractionDigits: 3 })}`
  return `${usd(price.input)} in · ${usd(price.output)} out per million tokens`
}
