import { describe, expect, it } from 'vitest'
import type { AttachmentMeta, DocumentPicture } from './types'
import {
  documentFormat,
  documentLine,
  documentRuns,
  documentSummary,
  documentType,
  exportTip,
  pictureMarker,
  picturePlan,
  PICTURES_A_FILE,
  PICTURES_A_REQUEST,
} from './documents'

describe('documents', () => {
  it('knows documents by their extension, and how each is read', () => {
    expect(documentFormat('Q3 Plan.DOCX')).toBe('word')
    expect(documentFormat('budget.xlsx')).toBe('excel')
    expect(documentFormat('deck.pptx')).toBe('powerpoint')
    expect(documentFormat('notes.txt')).toBeNull()
    expect(documentType('old.doc')).toMatchObject({
      format: 'word',
      name: 'Word 97',
      reading: 'textutil',
      app: 'Pages',
    })
    expect(documentType('sheet.ods')).toMatchObject({ format: 'excel', reading: 'odf' })
    expect(documentType('budget.xls')).toMatchObject({ reading: 'spotlight', app: 'Numbers' })
    expect(documentType('talk.KEY')).toMatchObject({ format: 'powerpoint', name: 'Keynote', app: 'Keynote' })
  })

  it('says what to do with a document that couldn’t be read', () => {
    expect(exportTip('Plan.pages')).toBe('In Pages, choose File › Export To › Word, then attach that.')
    expect(exportTip('budget.xls')).toBe('Open it in Excel or Numbers and save it as .xlsx, then attach that.')
    expect(exportTip('letter.rtf')).toBe('Open it in Word and save it as .docx, then attach that.')
    expect(exportTip('deck.pptx')).toBeNull()
    expect(exportTip('notes.docs')).toBeNull()
  })

  it('sums one up for its chip', () => {
    expect(documentSummary({ format: 'word', words: 1200, parts: 0 })).toBe('1,200 words')
    expect(documentSummary({ format: 'excel', words: 0, parts: 1 })).toBe('1 sheet')
    expect(documentSummary({ format: 'powerpoint', words: 0, parts: 12 })).toBe('12 slides')
  })
})

describe('pictures in Office files (8.10)', () => {
  const pictures = (n: number, extra: Partial<DocumentPicture> = {}): DocumentPicture[] =>
    Array.from({ length: n }, (_, i) => ({ at: 0, path: `ppt/media/image${i}.png`, ...extra }))
  const file = (id: string, n: number, more: Partial<NonNullable<AttachmentMeta['document']>> = {}) => ({
    id,
    kind: 'document' as const,
    name: `${id}.pptx`,
    mediaType: '',
    size: 1,
    document: { format: 'powerpoint' as const, chars: 1, words: 1, parts: 1, pictures: pictures(n), ...more },
  })
  const user = (...attachments: ReturnType<typeof file>[]) => ({ role: 'user' as const, attachments })

  it('sends up to 20 of a file’s pictures and 50 a request, newest files first', () => {
    const plan = picturePlan([user(file('old', 20)), user(file('mid', 20)), user(file('new', 25))], true)
    const count = (id: string, going: string) => plan.get(id)!.filter((g) => g === going).length
    expect(count('new', 'sent')).toBe(PICTURES_A_FILE)
    expect(count('new', 'file-cap')).toBe(5)
    expect(count('mid', 'sent')).toBe(20)
    expect(count('old', 'sent')).toBe(PICTURES_A_REQUEST - 40)
    expect(count('old', 'request-cap')).toBe(10)
  })

  it('says why a picture doesn’t go', () => {
    const emf = {
      ...file('emf', 0),
      document: { ...file('emf', 0).document, pictures: pictures(1, { unreadable: 'EMF' }) },
    }
    expect(picturePlan([user(file('a', 1), emf)], false)).toEqual(
      new Map([
        ['a', ['unseen']],
        ['emf', ['unreadable']],
      ]),
    )
    expect(picturePlan([user(file('a', 1, { noPictures: true }))], true).get('a')).toEqual(['off'])
    // Before the latest summary, nothing is sent.
    expect(picturePlan([user(file('a', 1)), { role: 'summary', attachments: [] }], true).size).toBe(0)
  })

  it('names a picture by where it sat and why it isn’t there', () => {
    const p = { at: 0, path: 'x.png', slide: 3, alt: 'Q3 revenue' }
    expect(pictureMarker(p, 1, 'sent')).toBe('[Picture 2, slide 3: Q3 revenue]')
    expect(pictureMarker({ at: 0, path: 'x.png' }, 0, 'unseen')).toBe("[Picture 1 (a picture this model can't see)]")
    expect(pictureMarker({ at: 0, path: 'x.emf', unreadable: 'EMF' }, 0, 'unreadable')).toBe(
      "[Picture 1 (a picture in EMF, a format that can't be sent)]",
    )
  })

  it('cuts the text where shown pictures sat, and runs on past the rest', () => {
    const text = 'One\n\nTwo'
    const list = [
      { at: 3, path: 'a.png' },
      { at: 8, path: 'b.png' },
    ]
    const marker = (i: number) => `[${i}]`
    expect(documentRuns(text, list, marker, () => true)).toEqual([
      { text: 'One\n\n[0]' },
      { picture: 0 },
      { text: 'Two\n\n[1]' },
      { picture: 1 },
    ])
    expect(documentRuns(text, list, marker, (i) => i === 1)).toEqual([
      { text: 'One\n\n[0]\n\nTwo\n\n[1]' },
      { picture: 1 },
    ])
    expect(documentRuns(text, list, marker, () => false)).toEqual([{ text: 'One\n\n[0]\n\nTwo\n\n[1]' }])
  })

  it('says on the chip how the pictures go', () => {
    const info = { format: 'powerpoint' as const, words: 9, parts: 12, pictures: pictures(8), charts: 2 }
    expect(documentSummary(info)).toBe('12 slides · 8 pictures')
    expect(documentLine(info, { sees: true }).title).toContain('Its 2 charts go as tables')
    expect(documentLine(info, { sees: false }).text).toBe('12 slides · 8 pictures, not seen')
    expect(documentLine(info, { off: true, sees: true }).text).toBe('12 slides · without pictures')
    expect(documentLine({ ...info, pictures: [] }, { sees: true }).text).toBe('12 slides')
  })

  it('says a document read without its structure is text only, and which app reads all of it', () => {
    const info = { format: 'excel' as const, words: 40, parts: 0, textOnly: true }
    expect(documentLine(info, { sees: true, app: 'Numbers' })).toEqual({
      text: '40 words · no numbers',
      title:
        'Only its words were found, none of its numbers, by macOS’s Spotlight. ⋯ › Read with Numbers opens it in Numbers and reads all of it.',
    })
    expect(documentLine({ ...info, format: 'word' }, { sees: true }).text).toBe('40 words · text only')
    expect(documentLine({ format: 'word', words: 3, parts: 0, from: 'Plan.pages' }, { sees: true }).title).toContain(
      'Exported from Plan.pages.',
    )
  })
})
