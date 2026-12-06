import type { PdfInfo } from './types'

/**
 * PDFs: sent as the file itself to models that read them (each page as its text and an image),
 * as their extracted text to the rest. See docs/concepts/context.md.
 */

/** Anthropic and OpenAI take at most this many PDF pages in one request; past it, PDFs go as text. */
export const MAX_PDF_PAGES = 100

/** What a PDF sent as text says when it has none, so the model doesn't guess at its contents. */
export const noPdfText = (name: string): string => `[${name} has no text to read; it may be a scan]`

/**
 * Which PDFs a request sends as files rather than text, given in the order they're sent. The
 * newest go first, since they're what you're asking about, until MAX_PDF_PAGES. None when the
 * model can't read PDFs, nor one you chose to send as text.
 */
export function pdfsAsFiles(pdfs: (PdfInfo & { asText?: boolean })[], modelReadsPdf: boolean): boolean[] {
  const asFile = pdfs.map(() => false)
  if (!modelReadsPdf) return asFile
  let pages = 0
  for (let i = pdfs.length - 1; i >= 0; i--) {
    const pdf = pdfs[i]!
    if (pdf.asText || pages + pdf.pages > MAX_PDF_PAGES) continue
    asFile[i] = true
    pages += pdf.pages
  }
  return asFile
}
