import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  chartXml,
  fakePng,
  makeDocx,
  makePptx,
  makeXlsx,
  slideChart,
  slidePicture,
  wordChart,
  wordParagraph,
  wordPicture,
  wordTable,
} from '../../testing/make-office'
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

  it('leaves out the summary sheet Numbers adds to a file it exports', () => {
    const xlsx = makeXlsx({
      'Export Summary': [['This document was exported from Numbers. Each table was converted to an Excel worksheet.']],
      Budget: [['Item'], ['Desk']],
    })
    const read = readDocument('budget.xlsx', 'excel', xlsx)
    expect(read.text).toBe('## Sheet: Budget\nItem\nDesk')
    expect(read.info.parts).toBe(1)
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

describe('pictures and charts (8.10)', () => {
  it('notes where each slide’s pictures sit, with alt text, and turns charts into tables', () => {
    const pptx = makePptx(
      [
        {
          text: ['Q3 review'],
          shapes: slidePicture('rId2', 'Team photo') + slideChart('rId3'),
          links: { rId2: '../media/image1.png', rId3: '../charts/chart1.xml' },
          notes: 'Smile.',
        },
        { text: ['Next'], shapes: slidePicture('rId2'), links: { rId2: '../media/image2.jpeg' } },
      ],
      {
        'ppt/media/image1.png': fakePng(800, 600),
        'ppt/media/image2.jpeg': new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
        'ppt/charts/chart1.xml': chartXml({
          title: 'Revenue',
          categories: ['Q1', 'Q2'],
          series: [
            { name: '2023', values: [10, 12.5] },
            { name: '2024', values: [11, 0.1 + 0.2] },
          ],
        }),
      },
    )
    const read = readDocument('deck.pptx', 'powerpoint', pptx)
    expect(read.text).toBe(
      [
        '## Slide 1\nQ3 review',
        '[Chart, slide 1: Revenue, a column chart]\n|  | 2023 | 2024 |\n| --- | --- | --- |\n| Q1 | 10 | 11 |\n| Q2 | 12.5 | 0.3 |\nNotes: Smile.',
        '## Slide 2\nNext',
      ].join('\n\n'),
    )
    const [photo, next] = read.info.pictures!
    expect(photo).toEqual({
      at: '## Slide 1\nQ3 review'.length,
      path: 'ppt/media/image1.png',
      slide: 1,
      alt: 'Team photo',
    })
    expect(next).toMatchObject({ at: read.text.length, path: 'ppt/media/image2.jpeg', slide: 2 })
    expect(read.info).toMatchObject({ charts: 1, parts: 2 })
  })

  it('leaves out tiny pictures, repeats, pictures behind the slide and missing ones', () => {
    const logo = fakePng(300, 100, 1)
    const pptx = makePptx(
      [
        {
          text: ['One'],
          shapes:
            '<p:bg><p:bgPr><a:blipFill><a:blip r:embed="rId5"/></a:blipFill></p:bgPr></p:bg>' +
            slidePicture('rId2') +
            slidePicture('rId3') +
            slidePicture('rId4'),
          links: {
            rId2: '../media/logo.png',
            rId3: '../media/bullet.png',
            rId4: '../media/gone.png',
            rId5: '../media/back.png',
          },
        },
        // The same logo saved again under another name.
        { text: ['Two'], shapes: slidePicture('rId2'), links: { rId2: '../media/logo2.png' } },
      ],
      {
        'ppt/media/logo.png': logo,
        'ppt/media/logo2.png': logo,
        'ppt/media/bullet.png': fakePng(32, 32),
        'ppt/media/back.png': fakePng(1000, 800, 2),
      },
    )
    const read = readDocument('deck.pptx', 'powerpoint', pptx)
    expect(read.info.pictures!.map((p) => p.path)).toEqual(['ppt/media/logo.png'])
    expect(read.text).toBe('## Slide 1\nOne\n\n## Slide 2\nTwo')
  })

  it('names a picture in a format models can’t take', () => {
    // Its alt text is only its file name, as older PowerPoint wrote it, so it's left out.
    const pptx = makePptx(
      [{ text: ['Diagram'], shapes: slidePicture('rId2', 'flow chart.emf'), links: { rId2: '../media/image1.emf' } }],
      {
        'ppt/media/image1.emf': new Uint8Array([1, 0, 0, 0]),
      },
    )
    expect(readDocument('deck.pptx', 'powerpoint', pptx).info.pictures).toEqual([
      { at: '## Slide 1\nDiagram'.length, path: 'ppt/media/image1.emf', slide: 1, unreadable: 'EMF' },
    ])
  })

  it('puts a Word picture after its paragraph, and one in a table after the table', () => {
    const docx = makeDocx(
      [
        wordParagraph('Intro'),
        wordPicture('rId1', 'A cat'),
        `<w:tbl><w:tr><w:tc>${wordParagraph('Cell')}${wordPicture('rId2')}</w:tc></w:tr></w:tbl>`,
        wordChart('rId3'),
        wordParagraph('End'),
      ].join(''),
      { rId1: 'media/image1.png', rId2: 'media/image2.png', rId3: 'charts/chart1.xml' },
      {
        'word/media/image1.png': fakePng(400, 300, 1),
        'word/media/image2.png': fakePng(400, 300, 2),
        'word/charts/chart1.xml': chartXml({
          kind: 'pieChart',
          categories: ['Yes', 'No'],
          series: [{ name: 'Votes', values: [0.75, 0.25] }],
          format: '0%',
        }),
      },
    )
    const read = readDocument('report.docx', 'word', docx)
    expect(read.text).toBe(
      [
        'Intro',
        '| Cell |\n| --- |',
        '[Chart: a pie chart]\n|  | Votes |\n| --- | --- |\n| Yes | 75% |\n| No | 25% |',
        'End',
      ].join('\n\n'),
    )
    expect(read.info.pictures).toEqual([
      { at: 'Intro'.length, path: 'word/media/image1.png', alt: 'A cat' },
      { at: 'Intro\n\n| Cell |\n| --- |'.length, path: 'word/media/image2.png' },
    ])
    expect(read.info.charts).toBe(1)
  })

  it('still names a chart whose numbers it can’t read', () => {
    const docx = makeDocx(
      wordChart('rId1'),
      { rId1: 'charts/chartEx1.xml' },
      { 'word/charts/chartEx1.xml': '<cx:chartSpace/>' },
    )
    expect(readDocument('report.docx', 'word', docx).text).toBe("[Chart: a chart (its numbers couldn't be read)]")
  })

  it('leaves Excel without pictures', () => {
    expect(readDocument('b.xlsx', 'excel', makeXlsx({ A: [['x']] })).info.pictures).toBeUndefined()
  })
})
