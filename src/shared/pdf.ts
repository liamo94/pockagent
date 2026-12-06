import { PDF_PAGE_TOKENS, roomToSend } from './token-estimate'
import type { ModelInfo, PdfInfo } from './types'

/**
 * PDFs: sent as the file itself to models that read them (each page as its text and an image),
 * as their extracted text to the rest. See docs/concepts/context.md.
 */

/** Anthropic and OpenAI take at most this many PDF pages in one request; past it, PDFs go as text. */
export const MAX_PDF_PAGES = 100

/**
 * The share of a model's room that PDFs sent as files can take together. A chat is compacted at
 * 90% of the room (core/ai/context/compaction.ts), so a big PDF alone never sets that off, and the
 * chat about it has the rest before it does. Otherwise every message would summarise the chat,
 * the PDF with it once it's older than your latest message.
 */
export const PDF_ROOM_SHARE = 0.5

/** What a PDF sent as text says when it has none, so the model doesn't guess at its contents. */
export const noPdfText = (name: string): string => `[${name} has no text to read; it may be a scan]`

/**
 * How many pages of PDFs one request to `model` can send as files: up to MAX_PDF_PAGES, and only
 * as many as fit in PDF_ROOM_SHARE of its room at PDF_PAGE_TOKENS a page (27 for a 200K Claude
 * model). 0 when it can't read PDFs.
 */
export function pdfPageLimit(model: Pick<ModelInfo, 'capabilities' | 'limits'> | undefined): number {
  if (!model?.capabilities?.pdf) return 0
  if (!model.limits) return MAX_PDF_PAGES
  return Math.min(MAX_PDF_PAGES, Math.floor((roomToSend(model.limits) * PDF_ROOM_SHARE) / PDF_PAGE_TOKENS))
}

/**
 * Which PDFs a request sends as files rather than text, given in the order they're sent. The
 * newest go first, since they're what you're asking about, until `maxPages` (pdfPageLimit). None
 * when the model can't read PDFs, nor one you chose to send as text.
 */
export function pdfsAsFiles(pdfs: (PdfInfo & { asText?: boolean })[], maxPages: number): boolean[] {
  const asFile = pdfs.map(() => false)
  let pages = 0
  for (let i = pdfs.length - 1; i >= 0; i--) {
    const pdf = pdfs[i]!
    if (pdf.asText || pages + pdf.pages > maxPages) continue
    asFile[i] = true
    pages += pdf.pages
  }
  return asFile
}
