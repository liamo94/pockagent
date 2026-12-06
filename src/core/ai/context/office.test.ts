import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { makeDocx, makePptx, makeXlsx, wordParagraph, wordTable } from '../../testing/make-office'
import { isDateFormat, MAX_UNPACKED, readDocument } from './office'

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

  it('puts a text box’s text once, after the paragraph it sits in', () => {
    // Word saves a text box twice: as it is, and in mc:Fallback for older apps.
    const box = '<w:txbxContent><w:p><w:r><w:t>Pull quote</w:t></w:r></w:p></w:txbxContent>'
    const docx = makeDocx(
      `<w:p><w:r><w:t xml:space="preserve">Before </w:t></w:r><w:r><mc:AlternateContent xmlns:mc="m">` +
        `<mc:Choice><w:drawing><wps:txbx xmlns:wps="s">${box}</wps:txbx></w:drawing></mc:Choice>` +
        `<mc:Fallback><w:pict><v:textbox xmlns:v="v">${box}</v:textbox></w:pict></mc:Fallback>` +
        `</mc:AlternateContent></w:r><w:r><w:t>after.</w:t></w:r></w:p>${wordParagraph('Next')}`,
    )
    expect(readDocument('box.docx', 'word', docx).text).toBe('Before after.\n\nPull quote\n\nNext')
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

  it('tells a custom date or time format from a number format', () => {
    for (const code of ['dd/mm/yyyy', '"Due" d mmm', 'hh:mm:ss', 'mm:ss.0', 'h:mm AM/PM', '[$-409]mmmm yyyy']) {
      expect(isDateFormat(code), code).toBe(true)
    }
    for (const code of ['#,##0.00', '0.0\\m', '#,##0 "days"', '[Red]0.00', '_(* #,##0_)', '[h]:mm:ss', 'General']) {
      expect(isDateFormat(code), code).toBe(false)
    }
  })

  it('reads each slide’s text and notes, in order, without the slide number field', () => {
    const pptx = makePptx([{ text: ['Q3 review', 'Revenue up'], notes: 'Mention the hire.' }, { text: ['Questions?'] }])
    const read = readDocument('deck.pptx', 'powerpoint', pptx)
    expect(read.text).toBe('## Slide 1\nQ3 review\nRevenue up\nNotes: Mention the hire.\n\n## Slide 2\nQuestions?')
    expect(read.info).toMatchObject({ format: 'powerpoint', parts: 2 })
  })

  it('finds slides whichever way round a slide’s ids are written', () => {
    const zip = (files: Record<string, string>) =>
      zipSync(Object.fromEntries(Object.entries(files).map(([path, xml]) => [path, strToU8(xml)])))
    const pptx = zip({
      'ppt/presentation.xml':
        '<p:presentation><p:sldIdLst><p:sldId r:id="rId1" id="256"/></p:sldIdLst></p:presentation>',
      'ppt/_rels/presentation.xml.rels':
        '<Relationships><Relationship Id="rId1" Target="slides/slide1.xml"/></Relationships>',
      'ppt/slides/slide1.xml': '<p:sld><a:p><a:r><a:t>Hello</a:t></a:r></a:p></p:sld>',
    })
    expect(readDocument('deck.pptx', 'powerpoint', pptx).text).toBe('## Slide 1\nHello')
  })

  it('refuses a file whose text unpacks too big, whatever its zip says', () => {
    const docx = zipSync({ 'word/document.xml': new Uint8Array(MAX_UNPACKED + 1) })
    expect(() => readDocument('huge.docx', 'word', docx)).toThrow('huge.docx is too big to read')
    // A zip bomb claims a small size; the bytes that really come out are what count.
    const view = new DataView(docx.buffer, docx.byteOffset, docx.byteLength)
    for (let i = docx.length - 22; i >= 0; i--) {
      if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + 24, 100, true) // central directory
      if (view.getUint32(i, true) === 0x04034b50) view.setUint32(i + 22, 100, true) // local header
    }
    expect(() => readDocument('bomb.docx', 'word', docx)).toThrow('bomb.docx is too big to read')
  })

  it('says so when the file isn’t what its name says', () => {
    expect(() => readDocument('plan.docx', 'word', new TextEncoder().encode('not a zip'))).toThrow(
      'plan.docx couldn’t be read as a Word file. If it has a password, remove it first.',
    )
    expect(() => readDocument('budget.xlsx', 'excel', new TextEncoder().encode('not a zip'))).toThrow(
      'budget.xlsx couldn’t be read as an Excel file.',
    )
    expect(() => readDocument('deck.pptx', 'powerpoint', makeDocx(wordParagraph('Hi')))).toThrow(
      'deck.pptx couldn’t be read as a PowerPoint file.',
    )
  })
})
