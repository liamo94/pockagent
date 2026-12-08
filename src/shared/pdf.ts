import { latestSummary } from './compaction'
import { CHARS_PER_TOKEN, PDF_PAGE_TOKENS, roomToSend } from './token-estimate'
import type { AttachmentMeta, Message, ModelInfo, PdfInfo } from './types'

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

/**
 * Why a PDF goes as it does: as the file, or as its text because the model can't read PDFs, you
 * chose text, it's longer than the model's page limit, or it's with newer PDFs that fill the limit.
 */
export type PdfWhy = 'file' | 'model' | 'chosen' | 'too-long' | 'with-others'

export interface PdfGoing {
  asFile: boolean
  why: PdfWhy
  /** Switching between the file and its text changes how it goes: back to the file only if it'd fit. */
  canSwitch: boolean
}

/** How each PDF of a request goes (pdfsAsFiles), why, and whether switching it would change that. */
export function pdfsGoing(pdfs: (PdfInfo & { asText?: boolean })[], maxPages: number): PdfGoing[] {
  const asFiles = pdfsAsFiles(pdfs, maxPages)
  return pdfs.map((pdf, i) => {
    const asFile = asFiles[i]!
    const why: PdfWhy = asFile
      ? 'file'
      : maxPages === 0
        ? 'model'
        : pdf.asText
          ? 'chosen'
          : pdf.pages > maxPages
            ? 'too-long'
            : 'with-others'
    const asFileAgain = (): boolean =>
      pdfsAsFiles(
        pdfs.map((p, j) => (j === i ? { ...p, asText: false } : p)),
        maxPages,
      )[i]!
    return { asFile, why, canSwitch: asFile || (why === 'chosen' && asFileAgain()) }
  })
}

/** The PDFs a chat's next request sends, in order: those in your messages after the latest summary. */
export function sentPdfs(messages: Message[]): AttachmentMeta[] {
  return messages
    .slice(latestSummary(messages) + 1)
    .flatMap((m) => (m.role === 'user' ? m.attachments.filter((a) => a.pdf) : []))
}

/**
 * How each PDF in a chat goes in its next request, by attachment ID. A PDF before the latest
 * summary isn't sent, so it isn't in it.
 */
export function chatPdfs(messages: Message[], maxPages: number): Map<string, PdfGoing> {
  const pdfs = sentPdfs(messages)
  const going = pdfsGoing(
    pdfs.map((a) => a.pdf!),
    maxPages,
  )
  return new Map(pdfs.map((a, i) => [a.id, going[i]!]))
}

/** What sending one of a chat's PDFs as its text rather than the file does to each request. */
export interface TextSwitch {
  /**
   * Roughly how many fewer tokens it takes: about PDF_PAGE_TOKENS a page as the file, its text's
   * length as text. Less than that PDF alone saves when older ones take the room it leaves.
   */
  saves: number
  /** The older PDFs that go as the file in its place, having gone as text with it. */
  inPlace: string[]
  /** It has no text (a scan, likely), so as text the model reads nothing of it. */
  noText: boolean
}

export function textSwitch(messages: Message[], maxPages: number, attachmentId: string): TextSwitch {
  const pdfs = sentPdfs(messages)
  const going = (asText: boolean) => {
    const sent = pdfs.map((a) => ({ ...a.pdf!, asText: a.id === attachmentId ? asText : a.pdf!.asText }))
    const asFiles = pdfsAsFiles(sent, maxPages)
    const tokens = sent.reduce(
      (total, pdf, i) => total + (asFiles[i] ? pdf.pages * PDF_PAGE_TOKENS : Math.ceil(pdf.chars / CHARS_PER_TOKEN)),
      0,
    )
    return { asFiles, tokens }
  }
  const [file, text] = [going(false), going(true)]
  return {
    saves: file.tokens - text.tokens,
    inPlace: pdfs.filter((_, i) => text.asFiles[i] && !file.asFiles[i]).map((a) => a.name),
    noText: pdfs.find((a) => a.id === attachmentId)?.pdf?.chars === 0,
  }
}
