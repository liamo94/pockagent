import { createHash } from 'node:crypto'
import { MAX_PDF_PAGES } from '@shared/pdf'
import type { RecognizePages } from '../harness/helper/recognize-text'
import { isScannedPage, pdfText, readPdf, type ReadPdf } from './pdf'

/**
 * Scanned PDFs (8.9). A scan is pictures of pages with no text in them, so a model that gets a
 * PDF's text got nothing. Its pages without text of their own are read on this Mac by Vision
 * (harness/helper/recognize-text.ts), and their text goes in with the typed pages', marked as read
 * from a scan. A PDF is read once: attaching it starts the reading, and sending it waits for the
 * same reading if it hasn't finished. See docs/concepts/context.md.
 */

/** The most scanned pages read in one PDF, the providers' page limit for a PDF. The rest are named as unread. */
export const MAX_SCAN_PAGES = MAX_PDF_PAGES

/** Hears how far a reading has got: pages read of those it reads. */
export type ScanProgress = (done: number, total: number) => void

/** A PDF read with its scans, and why Vision couldn't read them, when it couldn't. */
export type ReadScan = ReadPdf & { failed?: string }

interface Job {
  done: Promise<ReadScan>
  progress: Set<ScanProgress>
  read: number
  total: number
}

/** How many readings are kept, by the PDF's bytes, for sending after attaching. */
const KEEP = 8

export class ScanReader {
  private jobs = new Map<string, Job>()

  /** `recognize` is null where there's no Vision (not a Mac): scans then go as the text they have. */
  constructor(private recognize: RecognizePages | null) {}

  /**
   * A PDF's text with its scanned pages read, the first MAX_SCAN_PAGES of them. Reading the same
   * PDF again, while it's being read or after, shares that reading. Never throws for Vision: a
   * reading that fails gives the typed text, saying why in `failed`, and is tried again next time.
   * Throws only for a PDF that can't be read at all, as readPdf does.
   */
  async read(name: string, data: Uint8Array, progress?: ScanProgress): Promise<ReadScan> {
    const typed = await readPdf(name, data)
    const scanned = typed.pages.flatMap((text, i) => (isScannedPage(text) ? [i + 1] : []))
    if (scanned.length === 0) return typed
    const recognize = this.recognize
    if (!recognize) return { ...typed, info: { ...typed.info, read: 0 } }
    const key = createHash('sha1').update(data).digest('hex')
    let job = this.jobs.get(key)
    if (!job) {
      const started: Job = { done: Promise.resolve(typed), progress: new Set(), read: 0, total: 0 }
      started.done = this.run(typed, scanned, data, started, recognize)
      started.done.then((read) => read.failed && this.jobs.delete(key))
      job = started
      this.jobs.set(key, job)
      if (this.jobs.size > KEEP) this.jobs.delete(this.jobs.keys().next().value!)
    }
    if (progress) {
      job.progress.add(progress)
      if (job.total) progress(job.read, job.total)
    }
    try {
      return await job.done
    } finally {
      if (progress) job.progress.delete(progress)
    }
  }

  private async run(
    typed: ReadPdf,
    scanned: number[],
    data: Uint8Array,
    job: Job,
    recognize: RecognizePages,
  ): Promise<ReadScan> {
    const pages = scanned.slice(0, MAX_SCAN_PAGES)
    const found = new Map<number, string>()
    job.total = pages.length
    try {
      await recognize(data, pages, (page, text) => {
        found.set(page, text)
        job.read = found.size
        for (const hear of job.progress) hear(job.read, job.total)
      })
    } catch (error) {
      return { ...typed, info: { ...typed.info, read: 0 }, failed: (error as Error).message }
    }
    // What Vision read stands in for a page's own text only when there's more of it: a typed page
    // that's just short keeps its text.
    const sent = typed.pages.map((text, i) => {
      const read = found.get(i + 1) ?? ''
      return read.length > text.length ? { text: read, fromScan: true } : { text }
    })
    return {
      info: {
        ...typed.info,
        chars: sent.reduce((total, page) => total + page.text.length, 0),
        read: sent.filter((page) => page.fromScan).length,
      },
      text: pdfText(sent, scanned.slice(MAX_SCAN_PAGES)),
      pages: sent.map((page) => page.text),
    }
  }
}
