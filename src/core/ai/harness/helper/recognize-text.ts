import type { RunHelper } from './helper'

/**
 * Text recognition on this Mac (8.9): the helper's `recognize`, which draws a PDF's pages with
 * PDFKit and reads the text in each picture with Vision. Free, private and on the device, so it
 * works in local-only mode. The PDF goes to the helper on stdin, never written to disk.
 * See docs/concepts/context.md.
 */

/** Reads `pages` (from 1) of a PDF, telling `onPage` each one's text as it's read. */
export type RecognizePages = (
  data: Uint8Array,
  pages: number[],
  onPage: (page: number, text: string) => void,
) => Promise<void>

export const recognizeWith =
  (run: RunHelper): RecognizePages =>
  async (data, pages, onPage) => {
    for await (const line of run('recognize', { pdf: Buffer.from(data).toString('base64'), pages })) {
      if (line.type === 'page' && typeof line.page === 'number' && typeof line.text === 'string')
        onPage(line.page, line.text.trim())
    }
  }
