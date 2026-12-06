import { createHash } from 'node:crypto'
import { extractText, getDocumentProxy } from 'unpdf'
import type { PdfInfo } from '@shared/types'

/**
 * Reading a PDF's text, for models that can't read PDFs themselves and for a PDF you chose to send
 * as text (shared/pdf.ts). Each page's text is marked with its number, so the model can say where
 * something is. A scan has no text, only pictures of pages. See docs/concepts/context.md.
 */

export interface ReadPdf {
  info: PdfInfo
  /** The text, `[Page 1]` and so on before each page's; empty when there's none. */
  text: string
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
    info: { pages: pages.length, chars },
    text: chars === 0 ? '' : trimmed.map((page, i) => `[Page ${i + 1}]\n${page}`).join('\n\n'),
  }
  recent.set(key, read)
  if (recent.size > KEEP) recent.delete(recent.keys().next().value!)
  return read
}
