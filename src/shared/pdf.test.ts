import { describe, expect, it } from 'vitest'
import { chatPdfs, pdfPageLimit, pdfsAsFiles, pdfsGoing, textSwitch } from './pdf'
import type { Message } from './types'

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

describe('pdfsGoing', () => {
  it('says why each goes as it does, and whether switching it changes that', () => {
    expect(pdfsGoing([pdf(3)], 100)).toEqual([{ asFile: true, why: 'file', canSwitch: true }])
    expect(pdfsGoing([pdf(3)], 0)).toEqual([{ asFile: false, why: 'model', canSwitch: false }])
    expect(pdfsGoing([pdf(3, true)], 100)).toEqual([{ asFile: false, why: 'chosen', canSwitch: true }])
    expect(pdfsGoing([pdf(150)], 100)).toEqual([{ asFile: false, why: 'too-long', canSwitch: false }])
    expect(pdfsGoing([pdf(60), pdf(50)], 100)[0]).toEqual({ asFile: false, why: 'with-others', canSwitch: false })
  })

  it('offers the file again only if it would fit with the newer ones', () => {
    expect(pdfsGoing([pdf(60, true), pdf(50)], 100)[0]).toEqual({ asFile: false, why: 'chosen', canSwitch: false })
    expect(pdfsGoing([pdf(40, true), pdf(50)], 100)[0]!.canSwitch).toBe(true)
  })
})

describe('in a chat', () => {
  const ask = (id: string, pages: number, asText = false): Message =>
    ({
      id: `m-${id}`,
      role: 'user',
      parts: [],
      attachments: [
        { id, kind: 'pdf', name: `${id}.pdf`, mediaType: 'application/pdf', size: 1, pdf: pdf(pages, asText) },
      ],
    }) as unknown as Message
  const summary = {
    id: 's',
    role: 'summary',
    status: 'complete',
    parts: [{ type: 'text', text: 'So far' }],
    attachments: [],
  } as unknown as Message

  it('works out how each PDF after the latest summary goes, across messages', () => {
    const going = chatPdfs([ask('old', 10), summary, ask('a', 20), ask('b', 20)], 27)
    expect([...going.keys()]).toEqual(['a', 'b'])
    expect(going.get('a')).toMatchObject({ asFile: false, why: 'with-others' })
    expect(going.get('b')).toMatchObject({ asFile: true })
  })

  it('counts what switching one to text saves, less what older ones take back', () => {
    // 10 pages at 2,500 tokens as the file, or 10,000 characters at 4 a token as text.
    expect(textSwitch([ask('a', 10)], 100, 'a')).toEqual({ saves: 25_000 - 2_500, inPlace: [], noText: false })
    // With b as text, a fits as the file instead, so the request is only the difference smaller.
    expect(textSwitch([ask('a', 20), ask('b', 20)], 27, 'b')).toEqual({ saves: 0, inPlace: ['a.pdf'], noText: false })
    expect(textSwitch([ask('a', 20), ask('b', 25)], 27, 'b')).toEqual({
      saves: 5 * 2_250,
      inPlace: ['a.pdf'],
      noText: false,
    })
  })

  it('says when one has no text, so as text the model would read nothing of it', () => {
    const scan = {
      ...ask('scan', 4),
      attachments: [{ ...ask('scan', 4).attachments[0]!, pdf: { pages: 4, chars: 0, asText: false } }],
    }
    expect(textSwitch([scan], 100, 'scan')).toEqual({ saves: 10_000, inPlace: [], noText: true })
  })
})
