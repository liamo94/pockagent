import { hashText } from './mermaid'
import { foldKey } from './open-folds'

/**
 * Previews of HTML and SVG code blocks. Main serves each one as a page of its own at
 * `pockagent-preview://<id>` (main/previews.ts), with a Content-Security-Policy that keeps it off
 * the network unless you allow it, and the UI shows it in a sandboxed frame: the page can't reach
 * the app, open windows or go anywhere else. Its scripts only run once you ask, since no policy
 * stops a script reaching the network over WebRTC.
 */

export type PreviewKind = 'html' | 'svg'

export const PREVIEW_SCHEME = 'pockagent-preview'

/**
 * What a code block can be previewed as, from its language (and, for XML, its code). A block that
 * names no language is previewed when it's a whole SVG picture, as the reply shows it (it's
 * labelled svg there: renderer/src/lib/code-language.ts).
 */
export function previewKind(language: string | undefined, code: string): PreviewKind | null {
  const name = language?.toLowerCase()
  if (name === 'html' || name === 'htm' || name === 'xhtml') return 'html'
  const svg = /^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(code)
  if (name === 'svg' || (name === 'xml' && svg) || (!name && svg && /<\/svg>\s*$/i.test(code))) return 'svg'
  return null
}

/**
 * Whether a block shows its preview first: an SVG, or a whole page. A fragment (a `<div>`, a
 * `<button>`) shows its code first, since then the markup is usually the point.
 */
export const previewFirst = (kind: PreviewKind, code: string): boolean =>
  kind === 'svg' || /<!doctype\s+html|<html[\s>]|<body[\s>]/i.test(code)

/**
 * Whether a block has scripts to run: a `<script>`, an `on…=` handler or a `javascript:` link. It
 * errs towards yes, and only decides whether Run scripts is offered: the policy is what stops them.
 */
export const hasScripts = (code: string): boolean => /<script[\s>]|\son[a-z]+\s*=|javascript:/i.test(code)

/**
 * The store keys (shared/open-folds.ts) for a block switched from how it starts, for one allowed
 * online, and for one whose scripts you've run.
 */
export const previewKey = (messageId: string, code: string): string => foldKey(messageId, `preview-${hashText(code)}`)
export const webKey = (messageId: string, code: string): string => foldKey(messageId, `web-${hashText(code)}`)
export const scriptsKey = (messageId: string, code: string): string => foldKey(messageId, `scripts-${hashText(code)}`)

/**
 * The page's Content-Security-Policy. Offline, it can only use what's in it (inline styles, `data:`
 * and `blob:`), so drawing a reply contacts no server. Online (`web`), it can load styles, fonts
 * and images from anywhere, as pages built on a CDN expect. Its scripts are off, apart from the
 * one the app adds (`previewScript`, allowed by its `nonce`), until you run them (`scripts`):
 * then inline ones run, and online ones from anywhere. Either way, forms send nothing.
 */
export function previewPolicy(web: boolean, scripts: boolean, nonce: string): string {
  const rules = web
    ? ["default-src * data: blob: 'unsafe-inline'"]
    : [
        "default-src 'none'",
        "style-src 'unsafe-inline' data: blob:",
        'img-src data: blob:',
        'font-src data:',
        'media-src data: blob:',
      ]
  // Workers follow script-src. A nonce would turn 'unsafe-inline' off, so running scripts drops it:
  // the app's own script is inline, so it runs either way.
  const script = scripts ? `${web ? '* ' : ''}'unsafe-inline' 'unsafe-eval' data: blob:` : `'nonce-${nonce}'`
  return [...rules, `script-src ${script}`, "form-action 'none'", "base-uri 'none'"].join('; ')
}

/** What the page posts to the UI as its height changes, to be sized to fit. */
export interface PreviewHeight {
  type: 'pockagent-preview-height'
  height: number
}

/** What the page posts to the UI when you click a link in it, for the UI to open (5.18). */
export interface PreviewLink {
  type: 'pockagent-preview-link'
  href: string
  text: string
}

/**
 * Runs in every preview, scripts or not (`previewPolicy`). It reports the page's height to the
 * frame around it whenever it changes: the root element's own height, since `scrollHeight` is
 * never less than the frame's. And it hands a link you click to the UI, which opens it as it does
 * a link in a reply: in the frame, it would only reach an error page, as the window doesn't let its
 * frames load anything else. A link within the page (`#…`), or one the page's own script handled,
 * stays put.
 */
const previewScript = (nonce: string): string => `<script nonce="${nonce}">(() => {
  const post = () => parent.postMessage({ type: 'pockagent-preview-height', height: Math.ceil(document.documentElement.getBoundingClientRect().height) }, '*')
  new ResizeObserver(post).observe(document.documentElement)
  addEventListener('load', post)
  addEventListener('click', (event) => {
    const link = event.target instanceof Element && event.target.closest('a[href], a[*|href]')
    const href = link && (link.getAttribute('href') ?? link.getAttributeNS('http://www.w3.org/1999/xlink', 'href'))
    if (!href || href.startsWith('#')) return
    if (event.defaultPrevented) return
    event.preventDefault()
    parent.postMessage({ type: 'pockagent-preview-link', href: new URL(href, document.baseURI).href, text: link.textContent.trim() }, '*')
  })
  post()
})()</script>`

/**
 * The page main serves for a block: an HTML page as written (with a doctype if it has none), an
 * SVG centred on a page of its own, each with the app's script, which carries `nonce`.
 */
export function previewDocument(kind: PreviewKind, code: string, nonce: string): string {
  const script = previewScript(nonce)
  // Without a doctype a page renders in quirks mode, where it fills its frame and can't be measured.
  if (kind === 'html') return `${/^\s*<!doctype/i.test(code) ? '' : '<!doctype html>\n'}${code}\n${script}`
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>html, body { margin: 0 } body { display: flex; justify-content: center; padding: 12px } svg { max-width: 100%; height: auto }</style>
</head>
<body>
${code.replace(/^\s*<\?xml[^>]*>/i, '')}
${script}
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

/**
 * Whether a message from a preview's frame is a link to open: an address on the web, for mail,
 * or another app's, as a reply's link can be. Not one back to the preview itself, which is where
 * a relative link ends up.
 */
export const isPreviewLink = (data: unknown): data is PreviewLink =>
  typeof data === 'object' &&
  data !== null &&
  (data as PreviewLink).type === 'pockagent-preview-link' &&
  typeof (data as PreviewLink).href === 'string' &&
  typeof (data as PreviewLink).text === 'string' &&
  (data as PreviewLink).href.length <= 8192 &&
  !(data as PreviewLink).href.toLowerCase().startsWith(`${PREVIEW_SCHEME}:`)
