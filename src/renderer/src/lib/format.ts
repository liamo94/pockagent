import { formatTokens } from '@shared/format'
import { modelName, sameModel } from '@shared/model-ref'
import type { ModelLimits, ProviderInfo } from '@shared/types'

export { formatTokens, groupByDate, shortAgo, timeAgo } from '@shared/format'
export { modelName, sameModel }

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
export const formatShortcut = (accelerator: string): string => shortcutKeys(accelerator).join('')

/** "Control+Alt+Space" → ["⌃", "⌥", "Space"], one per key, as keycaps show them. */
export const shortcutKeys = (accelerator: string): string[] =>
  accelerator.split('+').map((part) => SYMBOLS[part] ?? part)

/** How a provider is paid for, in a few words. */
export const billingNote = (provider: ProviderInfo): string =>
  provider.billing === 'plan'
    ? 'Uses your subscription'
    : provider.billing === 'local'
      ? 'On this Mac · free'
      : 'Your API key · pay per use'

/** "1M-token context, replies up to 128K", or "Reads 272K tokens, …" when sending has its own limit. */
export function formatLimits({ context, input, output }: ModelLimits): string {
  const reads = input ? `Reads ${formatTokens(input)} tokens` : `${formatTokens(context)}-token context`
  return output ? `${reads}, replies up to ${formatTokens(output)}` : reads
}
