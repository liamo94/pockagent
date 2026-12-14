import { createHash } from 'node:crypto'
import { clipboard, ClipboardItem, nativeImage } from 'electron'
import { oneLine } from '@shared/format'
import { isWebUrl } from '@shared/pages'
import type { AttachmentInput, ClipboardOffer } from '@shared/types'

/**
 * Offers what's on the clipboard as an attachment when the window opens. Once you attach or
 * dismiss something (or it's a reply we just pasted back), it isn't offered again.
 */
export class ClipboardOffers {
  private handled: string | null = null
  /** What pockagent itself last put on the clipboard: clipboard history leaves it out (10.3). */
  private written: string | null = null

  async offer(): Promise<ClipboardOffer | null> {
    const current = await read()
    if (!current || current.signature === this.handled) return null
    return current.offer
  }

  async take(): Promise<AttachmentInput | null> {
    const current = await read()
    if (!current) return null
    this.handled = current.signature
    return current.attachment
  }

  /** The clipboard's text when it's one web link, for ⌘K → Attach page… to start from. */
  async link(): Promise<string | null> {
    if (await isPrivateClipboard()) return null
    const text = (await clipboard.readText()).trim()
    return isWebUrl(text) ? text : null
  }

  /** The clipboard's text for a prompt's `{{clipboard}}`, or null when it's private. */
  async text(): Promise<string | null> {
    if (await isPrivateClipboard()) return null
    return clipboard.readText()
  }

  async dismiss(): Promise<void> {
    this.handled = (await read())?.signature ?? null
  }

  /**
   * Puts text on the clipboard without offering it back to you. With `html`, the formatted version
   * goes too (shared/formatted.ts), and the app it's pasted into picks.
   */
  async writeText(text: string, html?: string): Promise<void> {
    if (html) await clipboard.write([new ClipboardItem({ 'text/plain': text, 'text/html': html })])
    else await clipboard.writeText(text)
    this.handled = this.written = signature(text)
  }

  /**
   * Puts a secret on the clipboard (the recovery code), marked concealed as password managers do,
   * so clipboard managers leave it out of their history and the clipboard chip never offers it.
   */
  async writeSecret(text: string): Promise<void> {
    try {
      await clipboard.write([new ClipboardItem({ 'text/plain': text, [osType('org.nspasteboard.ConcealedType')]: '' })])
    } catch {
      // Copied without the mark is still copied.
      await clipboard.writeText(text)
    }
    this.handled = this.written = signature(text)
  }

  /** Puts a PNG on the clipboard (a diagram, for Copy as image) without offering it back to you. */
  async writeImage(png: Uint8Array): Promise<void> {
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }) })])
    // macOS can hand back different bytes from the ones it was given, so note what reads back.
    this.handled = this.written = (await read())?.signature ?? null
  }

  /**
   * What's on the clipboard now, for clipboard history (10.3): not something concealed, and not
   * something pockagent put there itself. Null for neither text nor an image.
   */
  async snapshot(): Promise<ClipboardSnapshot | null> {
    const current = await read()
    if (!current || current.signature === this.written) return null
    const { attachment } = current
    const kind = attachment.kind === 'image' ? 'image' : 'text'
    return {
      signature: current.signature,
      kind,
      ...(kind === 'image' ? { image: attachment.data } : { text: new TextDecoder().decode(attachment.data) }),
      preview:
        kind === 'image' ? current.offer.preview : oneLine(new TextDecoder().decode(attachment.data)).slice(0, 200),
      size: attachment.data.byteLength,
    }
  }
}

/** What's on the clipboard, as clipboard history keeps it. */
export interface ClipboardSnapshot {
  signature: string
  kind: 'text' | 'image'
  text?: string
  image?: Uint8Array
  preview: string
  size: number
}

const signature = (value: string | Buffer): string => createHash('sha1').update(value).digest('hex')

/**
 * Password managers mark what they copy as concealed or transient so clipboard tools leave it
 * alone (nspasteboard.org). We never preview or attach those.
 */
const PRIVATE_TYPES = ['org.nspasteboard.ConcealedType', 'org.nspasteboard.TransientType']

/** How Electron names a macOS pasteboard type that has no MIME type. */
const osType = (type: string): string => `electron application/osclipboard;format="${type}"`

export async function isPrivateClipboard(): Promise<boolean> {
  const found = await Promise.all(
    PRIVATE_TYPES.map((type) =>
      // If this check isn't supported, carry on as before rather than breaking the clipboard chip.
      clipboard.has(osType(type)).catch(() => false),
    ),
  )
  return found.includes(true)
}

async function read(): Promise<{ signature: string; offer: ClipboardOffer; attachment: AttachmentInput } | null> {
  if (await isPrivateClipboard()) return null
  const [item] = await clipboard.read()
  if (!item) return null
  if (item.types.includes('image/png')) {
    const png = Buffer.from(await (await item.getType('image/png')).arrayBuffer())
    const { width, height } = nativeImage.createFromBuffer(png).getSize()
    return {
      signature: signature(png),
      offer: { kind: 'image', preview: `${width}×${height}` },
      attachment: { kind: 'image', name: 'Clipboard image.png', mediaType: 'image/png', data: new Uint8Array(png) },
    }
  }
  if (!item.types.includes('text/plain')) return null
  const text = await (await item.getType('text/plain')).text()
  if (!text.trim()) return null
  const preview = oneLine(text)
  return {
    signature: signature(text),
    offer: { kind: 'text', preview: preview.length > 60 ? `${preview.slice(0, 59)}…` : preview },
    attachment: { kind: 'text', name: 'Clipboard.txt', mediaType: 'text/plain', data: new TextEncoder().encode(text) },
  }
}
