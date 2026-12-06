import { describe, expect, it } from 'vitest'
import { makeDocx, makePptx, makeXlsx, wordParagraph, wordTable } from '../../testing/make-office'
import { readDocument } from './office'

describe('readDocument', () => {
  it('reads Word as paragraphs, headings, list items and tables', () => {
    const docx = makeDocx(
      [
        wordParagraph('Plan', { style: 'Title' }),
        wordParagraph('Goals', { style: 'Heading2' }),
        wordParagraph('Ship PDFs', { list: true }),
        wordParagraph('Ship Office files', { list: true }),
        wordTable([
          ['Task', 'Owner'],
          ['Parse | split', 'Liam'],
        ]),
        wordParagraph('Done.'),
      ].join(''),
    )
    const read = readDocument('plan.docx', 'word', docx)
    expect(read.text).toBe(
      [
        '# Plan',
        '## Goals',
        '- Ship PDFs',
        '- Ship Office files',
        '| Task | Owner |\n| --- | --- |\n| Parse \\| split | Liam |',
        'Done.',
      ].join('\n\n'),
    )
    expect(read.info).toMatchObject({ format: 'word', parts: 0, words: 13 })
  })

  it('reads each Excel sheet as CSV, with dates as dates', () => {
    const xlsx = makeXlsx({
      Budget: [
        ['Item', 'Cost', 'Due'],
        ['Laptop, 14"', 1499.5, { date: 45352 }],
        ['', '', ''],
        ['Desk', 300, { date: 45352.5 }],
      ],
      Notes: [['Approved']],
    })
    const read = readDocument('budget.xlsx', 'excel', xlsx)
    expect(read.text).toBe(
      [
        '## Sheet: Budget',
        'Item,Cost,Due',
        '"Laptop, 14""",1499.5,2024-03-01',
        '',
        'Desk,300,2024-03-01 12:00',
        '',
        '## Sheet: Notes',
        'Approved',
      ].join('\n'),
    )
    expect(read.info).toMatchObject({ format: 'excel', parts: 2 })
  })

  it('reads each slide’s text and notes, in order, without the slide number field', () => {
    const pptx = makePptx([{ text: ['Q3 review', 'Revenue up'], notes: 'Mention the hire.' }, { text: ['Questions?'] }])
    const read = readDocument('deck.pptx', 'powerpoint', pptx)
    expect(read.text).toBe('## Slide 1\nQ3 review\nRevenue up\nNotes: Mention the hire.\n\n## Slide 2\nQuestions?')
    expect(read.info).toMatchObject({ format: 'powerpoint', parts: 2 })
  })

  it('says so when the file isn’t what its name says', () => {
    expect(() => readDocument('plan.docx', 'word', new TextEncoder().encode('not a zip'))).toThrow(
      'plan.docx couldn’t be read as a Word file. If it has a password, remove it first.',
    )
    expect(() => readDocument('deck.pptx', 'powerpoint', makeDocx(wordParagraph('Hi')))).toThrow(
      'deck.pptx couldn’t be read as a PowerPoint file.',
    )
  })
})
