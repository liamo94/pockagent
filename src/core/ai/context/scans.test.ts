import { describe, expect, it, vi } from 'vitest'
import { makePdf } from '../../testing/make-pdf'
import type { RecognizePages } from '../harness/helper/recognize-text'
import { MAX_SCAN_PAGES, ScanReader } from './scans'

/** Vision, as a test: each page reads as "Scanned page N", and calls are counted. */
const fakeVision = () => {
  const recognize = vi.fn<RecognizePages>(async (_data, pages, onPage) => {
    for (const page of pages) onPage(page, `Scanned page ${page}`)
  })
  return recognize
}

describe('ScanReader', () => {
  it('leaves a PDF with text on every page as it is', async () => {
    const recognize = fakeVision()
    const read = await new ScanReader(recognize).read('a.pdf', makePdf(['A typed page about otters.']))
    expect(read.info).toEqual({ pages: 1, chars: 26, scanned: 0 })
    expect(recognize).not.toHaveBeenCalled()
  })

  it('reads the scanned pages of a mixed PDF, marked as read from a scan', async () => {
    const recognize = fakeVision()
    const read = await new ScanReader(recognize).read('mixed.pdf', makePdf(['A typed page about otters.', '', '7']))
    expect(recognize).toHaveBeenCalledWith(expect.any(Uint8Array), [2, 3], expect.any(Function))
    expect(read.text).toBe(
      '[Page 1]\nA typed page about otters.\n\n[Page 2, read from a scan]\nScanned page 2\n\n[Page 3, read from a scan]\nScanned page 3',
    )
    expect(read.info).toMatchObject({ pages: 3, scanned: 2, read: 2, chars: read.pages.join('').length })
  })

  it('keeps a short typed page when Vision reads no more than it has', async () => {
    const recognize = vi.fn<RecognizePages>(async (_data, pages, onPage) => pages.forEach((p) => onPage(p, 'Fin')))
    const read = await new ScanReader(recognize).read('a.pdf', makePdf(['The end.']))
    expect(read.text).toBe('[Page 1]\nThe end.')
    expect(read.info.read).toBe(0)
  })

  it('reads a PDF once: attaching and sending share it, and both hear how far it has got', async () => {
    let finish = (): void => {}
    const recognize = vi.fn<RecognizePages>(async (_data, pages, onPage) => {
      onPage(pages[0]!, 'First')
      await new Promise<void>((done) => (finish = done))
      onPage(pages[1]!, 'Second')
    })
    const reader = new ScanReader(recognize)
    const data = makePdf(['', ''])
    const heard: string[] = []
    const attaching = reader.read('scan.pdf', data, (read, total) => heard.push(`a ${read}/${total}`))
    await vi.waitFor(() => expect(heard).toEqual(['a 1/2']))
    const sending = reader.read('scan.pdf', data, (read, total) => heard.push(`s ${read}/${total}`))
    await vi.waitFor(() => expect(heard).toContain('s 1/2'))
    finish()
    expect((await sending).text).toBe((await attaching).text)
    expect(heard).toEqual(['a 1/2', 's 1/2', 'a 2/2', 's 2/2'])
    expect(recognize).toHaveBeenCalledTimes(1)
  })

  it(`reads at most ${MAX_SCAN_PAGES} scanned pages, naming the rest`, async () => {
    const recognize = fakeVision()
    const read = await new ScanReader(recognize).read('big.pdf', makePdf(Array<string>(MAX_SCAN_PAGES + 3).fill('')))
    expect(recognize.mock.calls[0]![1]).toHaveLength(MAX_SCAN_PAGES)
    expect(read.text.endsWith(`[Pages ${MAX_SCAN_PAGES + 1}–${MAX_SCAN_PAGES + 3} are scans not read]`)).toBe(true)
  })

  it('gives the typed text when Vision fails, says why, and tries again next time', async () => {
    const recognize = vi.fn<RecognizePages>().mockRejectedValueOnce(new Error('helper missing'))
    const reader = new ScanReader(recognize)
    const data = makePdf(['', 'A typed page about otters.'])
    const failed = await reader.read('a.pdf', data)
    expect(failed.failed).toBe('helper missing')
    expect(failed.info.read).toBe(0)
    expect(failed.text).toBe('[Page 2]\nA typed page about otters.')
    await reader.read('a.pdf', data)
    expect(recognize).toHaveBeenCalledTimes(2)
  })

  it('reads nothing off a Mac, saying none were read', async () => {
    expect((await new ScanReader(null).read('scan.pdf', makePdf(['']))).info).toEqual({
      pages: 1,
      chars: 0,
      scanned: 1,
      read: 0,
    })
  })
})
