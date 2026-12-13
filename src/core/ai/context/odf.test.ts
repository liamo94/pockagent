import { describe, expect, it } from 'vitest'
import { makeOdf } from '../../testing/make-office'
import { readOdf } from './odf'

describe('readOdf (8.11)', () => {
  it('reads a text document’s headings, lists, tables and spaces, without comments or footnotes', () => {
    const odt = makeOdf(
      '<office:text>' +
        '<text:h text:outline-level="2">Goals</text:h>' +
        '<text:p>Ship<text:s text:c="2"/>it<office:annotation><text:p>A comment</text:p></office:annotation>' +
        '<text:note><text:note-citation>1</text:note-citation><text:note-body><text:p>Footnote</text:p></text:note-body></text:note>.</text:p>' +
        '<text:list><text:list-item><text:p>One</text:p><text:list><text:list-item><text:p>Inner</text:p></text:list-item></text:list></text:list-item></text:list>' +
        '<table:table><table:table-row><table:table-cell><text:p>Task</text:p></table:table-cell><table:table-cell><text:p>Owner</text:p></table:table-cell></table:table-row>' +
        '<table:table-row><table:table-cell><text:p>Ship</text:p></table:table-cell><table:table-cell table:number-columns-repeated="2"/></table:table-row></table:table>' +
        '</office:text>',
    )
    const read = readOdf('plan.odt', 'word', odt)
    expect(read.text).toBe(
      ['## Goals', 'Ship  it.', '- One', '  - Inner', '| Task | Owner |\n| --- | --- |\n| Ship |  |'].join('\n\n'),
    )
    expect(read.info).toMatchObject({ format: 'word', parts: 0 })
  })

  it('reads each sheet as CSV with values, and skips filler rows and columns', () => {
    const cell = (attributes: string, text = '') =>
      `<table:table-cell ${attributes}>${text && `<text:p>${text}</text:p>`}</table:table-cell>`
    const ods = makeOdf(
      '<office:spreadsheet><table:table table:name="Budget">' +
        `<table:table-row>${cell('office:value-type="string"', 'Item')}${cell('office:value-type="string"', 'Cost')}${cell('office:value-type="string"', 'Due')}</table:table-row>` +
        `<table:table-row>${cell('office:value-type="string"', 'Laptop, 14"')}${cell('office:value-type="currency" office:value="1499.5"', '£1,499.50')}${cell('office:value-type="date" office:date-value="2024-03-01T14:30:00"', '01/03/24')}${cell('table:number-columns-repeated="16380"')}</table:table-row>` +
        `<table:table-row table:number-rows-repeated="2">${cell('table:number-columns-repeated="3"')}</table:table-row>` +
        `<table:table-row>${cell('office:value-type="boolean" office:boolean-value="true"', 'TRUE')}${cell('office:value-type="time" office:time-value="PT09H05M30S"', '09:05')}</table:table-row>` +
        `<table:table-row table:number-rows-repeated="1048570">${cell('table:number-columns-repeated="1024"')}</table:table-row>` +
        '</table:table><table:table table:name="Notes"><table:table-row>' +
        cell('office:value-type="string"', 'Approved') +
        '</table:table-row></table:table></office:spreadsheet>',
    )
    const read = readOdf('budget.ods', 'excel', ods)
    expect(read.text).toBe(
      [
        '## Sheet: Budget',
        'Item,Cost,Due',
        '"Laptop, 14""",1499.5,2024-03-01 14:30',
        '',
        '',
        'TRUE,09:05:30',
        '',
        '## Sheet: Notes',
        'Approved',
      ].join('\n'),
    )
    expect(read.info).toMatchObject({ format: 'excel', parts: 2 })
  })

  it('reads each slide’s text, then its notes', () => {
    const odp = makeOdf(
      '<office:presentation>' +
        '<draw:page draw:name="One"><draw:frame><draw:text-box><text:p>Q3 review</text:p><text:p>Revenue up</text:p></draw:text-box></draw:frame>' +
        '<presentation:notes><draw:frame><draw:text-box><text:p>Mention the hire.</text:p></draw:text-box></draw:frame></presentation:notes></draw:page>' +
        '<draw:page draw:name="Two"><draw:frame><draw:text-box><text:p>Questions?</text:p></draw:text-box></draw:frame></draw:page>' +
        '</office:presentation>',
    )
    const read = readOdf('deck.odp', 'powerpoint', odp)
    expect(read.text).toBe('## Slide 1\nQ3 review\nRevenue up\nNotes: Mention the hire.\n\n## Slide 2\nQuestions?')
    expect(read.info).toMatchObject({ parts: 2 })
  })

  it('says so for a file with a password, or one that isn’t OpenDocument', () => {
    const locked = makeOdf('<office:text/>', '<manifest:file-entry><manifest:encryption-data/></manifest:file-entry>')
    expect(() => readOdf('secret.odt', 'word', locked)).toThrow('secret.odt has a password')
    expect(() => readOdf('x.ods', 'excel', new TextEncoder().encode('nope'))).toThrow(
      'x.ods couldn’t be read as an OpenDocument file.',
    )
  })
})
