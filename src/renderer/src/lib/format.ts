export { groupByDate, timeAgo } from '@shared/format'
import type { ModelInfo, ModelRef, ProviderInfo } from '@shared/types'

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
