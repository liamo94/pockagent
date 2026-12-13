import { describe, expect, it } from 'vitest'
import { makePdf } from '../../testing/make-pdf'
import { pdfText, readPdf } from './pdf'

describe('readPdf', () => {
  it('reads each page’s text, marked with its number', async () => {
    const read = await readPdf('report.pdf', makePdf(['Revenue grew 12 percent.', 'Costs fell 3 percent in May.']))
    expect(read.info).toEqual({
      pages: 2,
      chars: 'Revenue grew 12 percent.'.length + 'Costs fell 3 percent in May.'.length,
      scanned: 0,
    })
    expect(read.text).toBe('[Page 1]\nRevenue grew 12 percent.\n\n[Page 2]\nCosts fell 3 percent in May.')
  })

  it('finds no text in a scan, and counts the pages with none of their own (8.9)', async () => {
    expect(await readPdf('scan.pdf', makePdf(['', '']))).toEqual({
      info: { pages: 2, chars: 0, scanned: 2 },
      text: '',
      pages: ['', ''],
    })
    // A page number alone isn't a page's text.
    expect((await readPdf('mixed.pdf', makePdf(['A typed page about otters.', '12']))).info.scanned).toBe(1)
  })

  it('marks a page read from a scan, and names the scans left unread', () => {
    expect(pdfText([{ text: 'Typed.' }, { text: 'Read.', fromScan: true }, { text: '' }], [4, 5])).toBe(
      '[Page 1]\nTyped.\n\n[Page 2, read from a scan]\nRead.\n\n[Pages 4–5 are scans not read]',
    )
    // Typed pages between unread scans aren't named as unread.
    expect(pdfText([], [101, 102, 103, 107, 110, 111])).toBe('[Pages 101–103, 107 and 110–111 are scans not read]')
    expect(pdfText([], [7])).toBe('[Page 7 is a scan not read]')
  })

  it('leaves the bytes it was given alone', async () => {
    const data = makePdf(['Hello (world)'])
    const size = data.byteLength
    expect((await readPdf('a.pdf', data)).text).toBe('[Page 1]\nHello (world)')
    expect(data.byteLength).toBe(size)
  })

  it('says so when the file isn’t a PDF', async () => {
    await expect(readPdf('notes.pdf', new TextEncoder().encode('not a pdf'))).rejects.toThrow(
      'notes.pdf couldn’t be read as a PDF.',
    )
  })
})
