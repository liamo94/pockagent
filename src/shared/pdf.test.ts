import { describe, expect, it } from 'vitest'
import { pdfPageLimit, pdfsAsFiles } from './pdf'

const pdf = (pages: number, asText = false) => ({ pages, chars: pages * 1000, asText })

describe('pdfPageLimit', () => {
  it('is none for a model that can’t read PDFs', () => {
    expect(pdfPageLimit({ capabilities: { vision: true } })).toBe(0)
    expect(pdfPageLimit(undefined)).toBe(0)
  })

  it('fits half the model’s room, up to 100 pages', () => {
    // 200K, less 64K for the reply: half of 136K is 68K, 27 pages at 2,500 tokens.
    expect(pdfPageLimit({ capabilities: { pdf: true }, limits: { context: 200_000, output: 64_000 } })).toBe(27)
    expect(pdfPageLimit({ capabilities: { pdf: true }, limits: { context: 1_000_000, output: 64_000 } })).toBe(100)
    expect(pdfPageLimit({ capabilities: { pdf: true } })).toBe(100)
  })
})

describe('pdfsAsFiles', () => {
  it('sends PDFs as files to a model that reads them, and as text to one that doesn’t', () => {
    expect(pdfsAsFiles([pdf(3), pdf(5)], 100)).toEqual([true, true])
    expect(pdfsAsFiles([pdf(3), pdf(5)], 0)).toEqual([false, false])
  })

  it('keeps one you chose to send as text as text', () => {
    expect(pdfsAsFiles([pdf(3, true), pdf(5)], 100)).toEqual([false, true])
  })

  it('fits up to the page limit, newest first, and sends the rest as text', () => {
    expect(pdfsAsFiles([pdf(60), pdf(30), pdf(50)], 100)).toEqual([false, true, true])
    expect(pdfsAsFiles([pdf(150)], 100)).toEqual([false])
    expect(pdfsAsFiles([pdf(100)], 100)).toEqual([true])
    expect(pdfsAsFiles([pdf(20), pdf(10)], 27)).toEqual([false, true])
  })
})
