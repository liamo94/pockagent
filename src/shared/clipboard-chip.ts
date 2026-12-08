import type { ClipboardOffer } from './types'

/**
 * The clipboard chip, which offers what you last copied when the window opens (main/clipboard.ts).
 * It shows the start of it, which you may not want on screen, say while sharing it, so you can have
 * it show only what kind of thing it is, or not at all (7.8).
 */
export const CLIPBOARD_CHIP = {
  show: 'Show what’s copied',
  kind: 'Only “Text” or “Image”',
  off: 'Off',
} as const

export type ClipboardChip = keyof typeof CLIPBOARD_CHIP

export const CLIPBOARD_CHIP_IDS = Object.keys(CLIPBOARD_CHIP) as [ClipboardChip, ...ClipboardChip[]]

/**
 * What main sends the UI for the chip: the offer as it is, without its preview, or none. Main
 * doesn't read the clipboard at all when it's off.
 */
export function chipOffer(offer: ClipboardOffer | null, chip: ClipboardChip): ClipboardOffer | null {
  if (!offer || chip === 'off') return null
  return chip === 'kind' ? { ...offer, preview: '' } : offer
}

/** What the chip says: the preview, or only its kind when there's none. */
export const chipLabel = (offer: ClipboardOffer): string =>
  offer.kind === 'image'
    ? `Clipboard image${offer.preview ? ` ${offer.preview}` : ''}`
    : offer.preview || 'Clipboard text'
