import { protocol } from 'electron'
import type { ChatStore } from '@core/storage/chat-store'
import type { AttachmentInput } from '@shared/types'

/** Attachment images are served to the UI as pockagent-attachment://<id>. */
const SCHEME = 'pockagent-attachment'
/** The UI shrinks images well below this; it's what Anthropic accepts, so nothing bigger gets saved. */
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const MAX_TEXT_BYTES = 2 * 1024 * 1024

/** Must run before the app is ready. */
export function registerAttachmentScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ])
}

export function serveAttachments(store: ChatStore): void {
  protocol.handle(SCHEME, async (request) => {
    const found = await store.getAttachmentData(new URL(request.url).hostname)
    if (!found) return new Response('Not found', { status: 404 })
    return new Response(Buffer.from(found.data), { headers: { 'content-type': found.mediaType } })
  })
}

/** Attachments come from the UI, so check them before saving. */
export function checkAttachments(attachments: AttachmentInput[]): void {
  for (const a of attachments) {
    if (a.kind !== 'image' && a.kind !== 'text') throw new Error('Only images and text files can be attached.')
    const limit = a.kind === 'image' ? MAX_IMAGE_BYTES : MAX_TEXT_BYTES
    if (a.data.byteLength > limit) throw new Error(`${a.name} is too large to attach.`)
  }
}
