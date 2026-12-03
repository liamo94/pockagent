export { groupByDate, timeAgo } from '@shared/format'
import type { ModelInfo, ModelLimits, ModelRef, ProviderInfo } from '@shared/types'

const SYMBOLS: Record<string, string> = {
  Control: '⌃',
  Alt: '⌥',
  Shift: '⇧',
  Command: '⌘',
  CommandOrControl: '⌘',
  Space: 'Space',
  Up: '↑',
  Down: '↓',
  Left: '←',
  Right: '→',
  Enter: '↩',
  Return: '↩',
  Backspace: '⌫',
  Escape: '⎋',
}

/** "Control+Alt+Space" → "⌃⌥Space" */
export function formatShortcut(accelerator: string): string {
  return accelerator
    .split('+')
    .map((part) => SYMBOLS[part] ?? part)
    .join('')
}

export const sameModel = (a: ModelRef | null | undefined, b: ModelRef | null | undefined): boolean =>
  !!a && !!b && a.providerId === b.providerId && a.modelId === b.modelId

export function modelName(models: ModelInfo[], ref: ModelRef | null | undefined): string {
  if (!ref) return 'No model'
  return models.find((m) => sameModel(m, ref))?.name ?? ref.modelId
}

/** How a provider is paid for, in a few words. */
export const billingNote = (provider: ProviderInfo): string =>
  provider.billing === 'plan' ? 'Uses your subscription' : 'Your API key · pay per use'

/** 272000 → "272K", 1050000 → "1.05M" */
const tokenCount = (n: number): string =>
  n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(2)}M` : n >= 1000 ? `${Math.round(n / 1000)}K` : String(n)

/** "1M-token context, replies up to 128K", or "Reads 272K tokens, …" when sending has its own limit. */
export function formatLimits({ context, input, output }: ModelLimits): string {
  const reads = input ? `Reads ${tokenCount(input)} tokens` : `${tokenCount(context)}-token context`
  return output ? `${reads}, replies up to ${tokenCount(output)}` : reads
}
