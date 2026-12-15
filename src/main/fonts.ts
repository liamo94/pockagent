import { readFile } from 'node:fs/promises'
import { protocol } from 'electron'

/** Apple's own fonts for messages (12.18), served as `pockagent-font://<name>` to styles.css. */
export const FONT_SCHEME = 'pockagent-font'

/**
 * New York and SF Pro Rounded are macOS's own, but private to its system frameworks: Chromium
 * lists only the fonts any app may pick, so `ui-serif` and `ui-rounded` fall back to Times and SF
 * Pro. This hands the UI the Mac's own files, read-only, by a fixed name each. Nothing is
 * downloaded or bundled; a Mac without one leaves the fallback in styles.css.
 */
const FONTS: Record<string, string> = {
  'new-york': '/System/Library/Fonts/NewYork.ttf',
  'new-york-italic': '/System/Library/Fonts/NewYorkItalic.ttf',
  rounded: '/System/Library/Fonts/SFNSRounded.ttf',
}

export function serveSystemFonts(): void {
  protocol.handle(FONT_SCHEME, async (request) => {
    const path = FONTS[new URL(request.url).hostname]
    const data = path ? await readFile(path).catch(() => null) : null
    if (!data) return new Response('Not found', { status: 404 })
    return new Response(data, { headers: { 'content-type': 'font/ttf', 'access-control-allow-origin': '*' } })
  })
}
