import { describe, expect, it } from 'vitest'
import { makePdf } from '../../testing/make-pdf'
import { readPdf } from './pdf'

describe('readPdf', () => {
  it('reads each page’s text, marked with its number', async () => {
    const read = await readPdf('report.pdf', makePdf(['Revenue grew 12 percent.', 'Costs fell.']))
    expect(read.info).toEqual({ pages: 2, chars: 'Revenue grew 12 percent.'.length + 'Costs fell.'.length })
    expect(read.text).toBe('[Page 1]\nRevenue grew 12 percent.\n\n[Page 2]\nCosts fell.')
  })

  it('finds no text in a scan', async () => {
    expect(await readPdf('scan.pdf', makePdf(['', '']))).toEqual({ info: { pages: 2, chars: 0 }, text: '' })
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
