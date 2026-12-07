import { describe, expect, it } from 'vitest'
import { documentFormat, documentSummary, exportTip } from './documents'

describe('documents', () => {
  it('knows Office files by their extension', () => {
    expect(documentFormat('Q3 Plan.DOCX')).toBe('word')
    expect(documentFormat('budget.xlsx')).toBe('excel')
    expect(documentFormat('deck.pptx')).toBe('powerpoint')
    expect(documentFormat('notes.txt')).toBeNull()
    expect(documentFormat('old.doc')).toBeNull()
  })

  it('says how to export an iWork file', () => {
    expect(exportTip('Plan.pages')).toBe(
      'pockagent can’t read Pages files yet. In Pages, choose File › Export To › Word or PDF, then attach that.',
    )
    expect(exportTip('budget.numbers')).toContain('Excel or CSV')
    expect(exportTip('deck.key')).toContain('Keynote')
    expect(exportTip('deck.pptx')).toBeNull()
  })

  it('says how to save an older Office file as one it reads', () => {
    expect(exportTip('Report.DOC')).toBe(
      'pockagent can’t read older Word files (.doc) yet. In Word, choose File › Save As and pick .docx, then attach that.',
    )
    expect(exportTip('budget.xls')).toContain('Excel files (.xls)')
    expect(exportTip('deck.ppt')).toContain('pick .pptx')
    expect(exportTip('notes.docs')).toBeNull()
  })

  it('sums one up for its chip', () => {
    expect(documentSummary({ format: 'word', words: 1200, parts: 0 })).toBe('1,200 words')
    expect(documentSummary({ format: 'excel', words: 0, parts: 1 })).toBe('1 sheet')
    expect(documentSummary({ format: 'powerpoint', words: 0, parts: 12 })).toBe('12 slides')
  })
})
