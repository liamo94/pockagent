import { describe, expect, it } from 'vitest'
import { tableAsTsv } from './plain-text'
import type { Element, Root } from 'hast'
import { MIN_COLUMN, rehypeTableColumns, tableAsCsv, tableAt } from './tables'

const TABLE = `| Name | Price |
| :--- | ----: |
| **Tea**, green | 2.50 |
| [Cake](https://example.com) | 3 |`

describe('tableAt', () => {
  it('gives the Markdown as written, and the cells as plain text', () => {
    const text = `Some prices:\n\n${TABLE}\n\nThat's all.`
    expect(tableAt(text, text.indexOf('|'))).toEqual({
      markdown: TABLE,
      spreadsheet: 'Name\tPrice\nTea, green\t2.50\nCake (https://example.com)\t3',
      csv: 'Name,Price\n"Tea, green",2.50\nCake (https://example.com),3',
    })
  })

  it('leaves out the quote marks or indent before a nested table', () => {
    const quoted = TABLE.split('\n')
      .map((line) => `> ${line}`)
      .join('\n')
    expect(tableAt(quoted, 2)?.markdown).toBe(TABLE)
    const listed = `- Prices:\n\n${TABLE.split('\n')
      .map((line) => `  ${line}`)
      .join('\n')}`
    expect(tableAt(listed, listed.indexOf('|'))?.markdown).toBe(TABLE)
  })

  it('finds nothing where no table starts', () => {
    expect(tableAt(TABLE, 3)).toBeNull()
    expect(tableAt('Just text', 0)).toBeNull()
  })
})

describe('tableAsCsv', () => {
  it('quotes cells with commas, quotes or line breaks', () => {
    expect(
      tableAsCsv([
        ['a', 'b,c'],
        ['say "hi"', 'one\ntwo'],
      ]),
    ).toBe('a,"b,c"\n"say ""hi""","one\ntwo"')
  })
})

describe('tableAsTsv', () => {
  it('turns tabs and line breaks inside a cell into spaces, so the cell stays one cell', () => {
    expect(
      tableAsTsv([
        ['a\tb', 'one\ntwo'],
        ['c', 'd'],
      ]),
    ).toBe('a b\tone two\nc\td')
  })
})

describe('rehypeTableColumns', () => {
  const element = (tagName: string, children: Element['children']): Element => ({
    type: 'element',
    tagName,
    properties: {},
    children,
  })
  const row = (tag: string, cells: string[]): Element =>
    element(
      'tr',
      cells.map((text) => element(tag, [{ type: 'text', value: text }])),
    )

  it('sizes each column from its longest cell, up to a limit', () => {
    const long = 'a sentence much longer than the limit'
    const rows = [row('th', ['Key', 'About']), row('td', ['⌘K', long]), row('td', ['Esc', 'Hides'])]
    const tree: Root = {
      type: 'root',
      children: [element('table', [element('thead', [rows[0]!]), element('tbody', rows.slice(1))])],
    }
    rehypeTableColumns()(tree)
    expect(rows.map((r) => (r.children as Element[]).map((cell) => cell.properties.style))).toEqual([
      ['--min-ch: 3', `--min-ch: ${MIN_COLUMN}`],
      ['--min-ch: 3', `--min-ch: ${MIN_COLUMN}`],
      ['--min-ch: 3', `--min-ch: ${MIN_COLUMN}`],
    ])
  })

  it('counts only a header’s longest word, so it wraps over a narrow column (12.28)', () => {
    const rows = [row('th', ['Output $/M']), row('td', ['15.00'])]
    const tree: Root = { type: 'root', children: [element('table', [element('tbody', rows)])] }
    rehypeTableColumns()(tree)
    expect((rows[1]!.children as Element[])[0]!.properties.style).toBe('--min-ch: 6')
  })
})
