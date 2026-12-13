import { createHash } from 'node:crypto'
import { extractText, getDocumentProxy } from 'unpdf'
import type { PdfInfo } from '@shared/types'

/**
 * Reading a PDF's text, for models that can't read PDFs themselves and for a PDF you chose to send
 * as text (shared/pdf.ts). Each page's text is marked with its number, so the model can say where
 * something is. A scan has no text, only pictures of pages: scans.ts reads those with Vision (8.9).
 * See docs/concepts/context.md.
 */

export interface ReadPdf {
  info: PdfInfo
  /** The text, `[Page 1]` and so on before each page's; empty when there's none. */
  text: string
  /** Each page's own text, trimmed: empty, or nearly, for a scanned page. */
  pages: string[]
}

/**
 * Fewer letters than this on a page, spaces aside, and it has no text of its own: a scan, with
 * perhaps a page number or a stamp typed on it.
 */
const MIN_PAGE_TEXT = 20

/** Whether a page's own text is too little to be its text, so it's a scan to read (8.9). */
export const isScannedPage = (text: string): boolean => text.replace(/\s/g, '').length < MIN_PAGE_TEXT

/** A page of a PDF as it's sent: its text, and whether that was read from a picture of it. */
export interface PdfPage {
  text: string
  fromScan?: boolean
}

/**
 * The text the model gets: each page's under its number, a page read from a scan saying so, as
 * Vision can misread. `unread` scanned pages, past the most that are read, are named at the end.
 */
export function pdfText(pages: PdfPage[], unread: number[] = []): string {
  const shown = pages.flatMap((page, i) =>
    page.text ? [`[Page ${i + 1}${page.fromScan ? ', read from a scan' : ''}]\n${page.text}`] : [],
  )
  if (unread.length > 0) shown.push(`[${pageList(unread)} ${unread.length === 1 ? 'is a scan' : 'are scans'} not read]`)
  return shown.join('\n\n')
}

/** "Page 7", "Pages 101–140", "Pages 101–120, 125 and 130–140": scans needn't be one run of pages. */
function pageList(pages: number[]): string {
  if (pages.length === 1) return `Page ${pages[0]}`
  const runs: [number, number][] = []
  for (const page of pages) {
    const last = runs.at(-1)
    if (last && page === last[1] + 1) last[1] = page
    else runs.push([page, page])
  }
  const named = runs.map(([from, to]) => (from === to ? String(from) : `${from}–${to}`))
  return `Pages ${named.length === 1 ? named[0] : `${named.slice(0, -1).join(', ')} and ${named.at(-1)}`}`
}

/** The last few read, by their bytes: attaching a PDF reads it, and sending it reads it again. */
const recent = new Map<string, ReadPdf>()
const KEEP = 8

/** Reads a PDF's pages and text. Throws a sentence to show you for one that's locked or broken. */
export async function readPdf(name: string, data: Uint8Array): Promise<ReadPdf> {
  const key = createHash('sha1').update(data).digest('hex')
  const cached = recent.get(key)
  if (cached) return cached
  let pages: string[]
  try {
    // A copy: PDF.js takes over the buffer it's given and leaves it empty.
    const pdf = await getDocumentProxy(new Uint8Array(data))
    pages = (await extractText(pdf, { mergePages: false })).text
  } catch (error) {
    const locked = (error as Error).name === 'PasswordException'
    throw new Error(locked ? `${name} is password-protected.` : `${name} couldn’t be read as a PDF.`, { cause: error })
  }
  const trimmed = pages.map((page) => page.trim())
  const chars = trimmed.reduce((total, page) => total + page.length, 0)
  const read: ReadPdf = {
    info: { pages: pages.length, chars, scanned: trimmed.filter(isScannedPage).length },
    text: pdfText(trimmed.map((text) => ({ text }))),
    pages: trimmed,
  }
  recent.set(key, read)
  if (recent.size > KEEP) recent.delete(recent.keys().next().value!)
  return read
}
