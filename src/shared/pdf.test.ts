import { describe, expect, it } from 'vitest'
import { pdfsAsFiles } from './pdf'

const pdf = (pages: number, asText = false) => ({ pages, chars: pages * 1000, asText })

describe('pdfsAsFiles', () => {
  it('sends PDFs as files to a model that reads them, and as text to one that doesn’t', () => {
    expect(pdfsAsFiles([pdf(3), pdf(5)], true)).toEqual([true, true])
    expect(pdfsAsFiles([pdf(3), pdf(5)], false)).toEqual([false, false])
  })

  it('keeps one you chose to send as text as text', () => {
    expect(pdfsAsFiles([pdf(3, true), pdf(5)], true)).toEqual([false, true])
  })

  it('fits up to 100 pages a request, newest first, and sends the rest as text', () => {
    expect(pdfsAsFiles([pdf(60), pdf(30), pdf(50)], true)).toEqual([false, true, true])
    expect(pdfsAsFiles([pdf(150)], true)).toEqual([false])
    expect(pdfsAsFiles([pdf(100)], true)).toEqual([true])
  })
})
