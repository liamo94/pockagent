import { protocol } from 'electron'
import type { ChatStore } from '@core/storage/chat-store'
import { audioType, MAX_TRANSCRIBE_BYTES } from '@shared/audio'
import { documentFormat } from '@shared/documents'
import { PREVIEW_SCHEME } from '@shared/html-preview'
import { FONT_SCHEME } from './fonts'
import { isWebUrl } from '@shared/pages'
import type { AttachmentInput } from '@shared/types'

/** Attachment images are served to the UI as pockagent-attachment://<id>. */
const SCHEME = 'pockagent-attachment'
/** The UI shrinks images well below this; it's what Anthropic accepts, so nothing bigger gets saved. */
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
export const MAX_TEXT_BYTES = 2 * 1024 * 1024
/**
 * Anthropic and OpenAI take requests up to 32 MB, and a PDF grows by a third as base64, so this
 * leaves room for the rest of the chat.
 */
export const MAX_PDF_BYTES = 20 * 1024 * 1024
const LIMITS = {
  image: MAX_IMAGE_BYTES,
  text: MAX_TEXT_BYTES,
  pdf: MAX_PDF_BYTES,
  document: MAX_PDF_BYTES,
  folder: MAX_TEXT_BYTES,
  audio: MAX_TRANSCRIBE_BYTES,
  page: MAX_TEXT_BYTES,
  chat: MAX_TEXT_BYTES,
  skill: MAX_TEXT_BYTES,
  app: 1024,
} satisfies Record<AttachmentInput['kind'], number>

/**
 * The app's own schemes: attachments, previews of HTML and SVG (main/previews.ts), and Apple's
 * fonts for messages (main/fonts.ts). Must run
 * before the app is ready, and only once: Electron keeps the last list it's given.
 */
export function registerSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
    { scheme: PREVIEW_SCHEME, privileges: { standard: true, secure: true } },
    // Fonts load as cross-origin requests, so the scheme takes CORS (main/fonts.ts).
    { scheme: FONT_SCHEME, privileges: { standard: true, secure: true, corsEnabled: true } },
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
    if (!Object.hasOwn(LIMITS, a.kind))
      throw new Error(
        'Only images, PDFs, Office files, audio, text files, folders, pages, chats, skills and apps can be attached.',
      )
    if (a.data.byteLength > LIMITS[a.kind]) throw new Error(`${a.name} is too large to attach.`)
    if (a.kind === 'pdf' && a.mediaType !== 'application/pdf') throw new Error(`${a.name} isn’t a PDF.`)
    if (a.kind === 'audio' && !a.audio) throw new Error(`${a.name} hasn’t been transcribed.`)
    if (a.kind === 'audio' && !audioType(a.name)) throw new Error(`${a.name} isn’t an audio file.`)
    if (a.kind === 'page' && !(a.page && isWebUrl(a.page.url) && a.mediaType === 'text/markdown'))
      throw new Error(`${a.name} has no link.`)
    if (a.kind === 'folder' && a.mediaType !== 'text/plain') throw new Error(`${a.name} isn’t a folder’s tree.`)
    if (a.kind === 'chat' && !(a.chat && a.mediaType === 'text/markdown')) throw new Error(`${a.name} isn’t a chat.`)
    if (a.kind === 'skill' && !(a.skill && a.mediaType === 'text/markdown')) throw new Error(`${a.name} isn’t a skill.`)
    if (a.kind === 'document' && !documentFormat(a.name)) throw new Error(`${a.name} isn’t a document pockagent reads.`)
    if (a.kind === 'app' && a.mediaType !== 'text/plain') throw new Error(`${a.name} isn’t an app.`)
  }
}
