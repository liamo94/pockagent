import { randomBytes, randomUUID } from 'node:crypto'
import { protocol } from 'electron'
import { PREVIEW_SCHEME, previewDocument, previewPolicy, type PreviewKind } from '@shared/html-preview'

/** A page this big is the most the UI can ask to preview. */
const MAX_BYTES = 2 * 1024 * 1024
/**
 * The pages kept to serve, the one shown last at the end: a preview drawn again, or enlarged,
 * loads its page again.
 */
const KEEP = 100

/**
 * Serves previews of HTML and SVG code blocks (shared/html-preview.ts) as
 * `pockagent-preview://<id>/`, each a page of its own with a Content-Security-Policy. Being on
 * their own origin, they don't share the window's policy, which would stop their scripts for good,
 * and in the UI's sandboxed frame they can't reach it.
 */
export class PreviewPages {
  private pages = new Map<string, { page: string; policy: string }>()

  /**
   * Stores a page to preview and returns its address. `web` lets it load from the internet, and
   * `scripts` runs its scripts.
   */
  add(kind: PreviewKind, code: string, web: boolean, scripts: boolean): string {
    if (kind !== 'html' && kind !== 'svg') throw new Error('Only HTML and SVG can be previewed.')
    if (typeof code !== 'string' || code.length > MAX_BYTES) throw new Error('This is too large to preview.')
    const id = randomUUID()
    // Lets the app's own script run while the page's don't. The page can't see it to copy it.
    const nonce = randomBytes(16).toString('base64')
    this.pages.set(id, { page: previewDocument(kind, code, nonce), policy: previewPolicy(web, scripts, nonce) })
    if (this.pages.size > KEEP) this.pages.delete(this.pages.keys().next().value!)
    return `${PREVIEW_SCHEME}://${id}/`
  }

  serve(): void {
    protocol.handle(PREVIEW_SCHEME, (request) => {
      const id = new URL(request.url).hostname
      const found = this.pages.get(id)
      if (!found) return new Response('This preview has gone. Show it again to reload it.', { status: 404 })
      // Shown again, it's kept longest: the UI keeps its addresses the same way (renderer/src/lib/previews.ts).
      this.pages.delete(id)
      this.pages.set(id, found)
      return new Response(found.page, {
        headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': found.policy },
      })
    })
  }
}
