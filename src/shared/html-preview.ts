import { hashText } from './mermaid'
import { foldKey } from './open-folds'

/**
 * Previews of HTML and SVG code blocks. Main serves each one as a page of its own at
 * `pockagent-preview://<id>` (main/previews.ts), with a Content-Security-Policy that keeps it off
 * the network unless you allow it, and the UI shows it in a sandboxed frame: scripts run, but
 * the page can't reach the app, open windows or go anywhere else.
 */

export type PreviewKind = 'html' | 'svg'

export const PREVIEW_SCHEME = 'pockagent-preview'

/** What a code block can be previewed as, from its language (and, for XML, its code). */
export function previewKind(language: string | undefined, code: string): PreviewKind | null {
  const name = language?.toLowerCase()
  if (name === 'html' || name === 'htm' || name === 'xhtml') return 'html'
  if (name === 'svg' || (name === 'xml' && /^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(code))) return 'svg'
  return null
}

/**
 * Whether a block shows its preview first: an SVG, or a whole page. A fragment (a `<div>`, a
 * `<button>`) shows its code first, since then the markup is usually the point.
 */
export const previewFirst = (kind: PreviewKind, code: string): boolean =>
  kind === 'svg' || /<!doctype\s+html|<html[\s>]|<body[\s>]/i.test(code)

/** The store keys (shared/open-folds.ts) for a block switched from how it starts, and for one allowed online. */
export const previewKey = (messageId: string, code: string): string => foldKey(messageId, `preview-${hashText(code)}`)
export const webKey = (messageId: string, code: string): string => foldKey(messageId, `web-${hashText(code)}`)

/**
 * The page's Content-Security-Policy. Offline, it can only use what's in it (inline scripts and
 * styles, `data:` and `blob:`), so drawing a reply contacts no server. Online (`web`), it can load
 * scripts, styles, fonts and images from anywhere, as pages built on a CDN expect. Either way,
 * forms send nothing.
 */
export function previewPolicy(web: boolean): string {
  const rules = web
    ? ["default-src * data: blob: 'unsafe-inline' 'unsafe-eval'"]
    : [
        "default-src 'none'",
        "script-src 'unsafe-inline' 'unsafe-eval' data: blob:",
        "style-src 'unsafe-inline' data: blob:",
        'img-src data: blob:',
        'font-src data:',
        'media-src data: blob:',
        'worker-src data: blob:',
      ]
  return [...rules, "form-action 'none'", "base-uri 'none'"].join('; ')
}

/** What the page posts to the UI as its height changes, to be sized to fit. */
export interface PreviewHeight {
  type: 'pockagent-preview-height'
  height: number
}

/**
 * Runs in every preview. It reports the page's height to the frame around it whenever it
 * changes: the root element's own height, since `scrollHeight` is never less than the frame's.
 * And it keeps links on the page: one that left would only reach an error page, as the window
 * doesn't let its frames load anything else.
 */
const PREVIEW_SCRIPT = `<script>(() => {
  const post = () => parent.postMessage({ type: 'pockagent-preview-height', height: Math.ceil(document.documentElement.getBoundingClientRect().height) }, '*')
  new ResizeObserver(post).observe(document.documentElement)
  addEventListener('load', post)
  addEventListener('click', (event) => {
    const link = event.target instanceof Element && event.target.closest('a[href]')
    if (link && !link.getAttribute('href').startsWith('#')) event.preventDefault()
  })
  post()
})()</script>`

/**
 * The page main serves for a block: an HTML page as written (with a doctype if it has none), an
 * SVG centred on a page of its own, each with `PREVIEW_SCRIPT`.
 */
export function previewDocument(kind: PreviewKind, code: string): string {
  // Without a doctype a page renders in quirks mode, where it fills its frame and can't be measured.
  if (kind === 'html') return `${/^\s*<!doctype/i.test(code) ? '' : '<!doctype html>\n'}${code}\n${PREVIEW_SCRIPT}`
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>html, body { margin: 0 } body { display: flex; justify-content: center; padding: 12px } svg { max-width: 100%; height: auto }</style>
</head>
<body>
${code.replace(/^\s*<\?xml[^>]*>/i, '')}
${PREVIEW_SCRIPT}
</body>
</html>`
}

/** Whether a message from a preview's frame is its height, and a sensible one. */
export const isPreviewHeight = (data: unknown): data is PreviewHeight =>
  typeof data === 'object' &&
  data !== null &&
  (data as PreviewHeight).type === 'pockagent-preview-height' &&
  Number.isFinite((data as PreviewHeight).height) &&
  (data as PreviewHeight).height >= 0
