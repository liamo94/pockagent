import type { MessageFont } from '@shared/appearance'

/** Each message font's faces, from the Mac's own files (main/fonts.ts), as styles.css names them. */
const FACES: Record<Exclude<MessageFont, 'system'>, { family: string; url: string; style?: string }[]> = {
  rounded: [{ family: 'Message Rounded', url: 'pockagent-font://rounded' }],
  serif: [
    { family: 'Message Serif', url: 'pockagent-font://new-york' },
    { family: 'Message Serif', url: 'pockagent-font://new-york-italic', style: 'italic' },
  ],
}

const added = new Set<MessageFont>()

/**
 * Adds a message font's faces the first time it's picked (12.18), so a Mac that never uses one
 * never reads it. Added from here rather than in styles.css, whose build would look for the URLs.
 * One that doesn't load leaves the fallback styles.css names.
 */
export function addMessageFont(font: MessageFont): void {
  if (font === 'system' || added.has(font)) return
  added.add(font)
  for (const { family, url, style = 'normal' } of FACES[font]) {
    const face = new FontFace(family, `url(${url}) format('truetype')`, { weight: '1 1000', style, display: 'swap' })
    document.fonts.add(face)
    void face.load().catch(() => {})
  }
}
