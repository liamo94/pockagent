import { unzipSync } from 'fflate'
import { SaxesParser } from 'saxes'
import { DOCUMENT_FORMATS, type DocumentFormat } from '@shared/documents'
import type { DocumentInfo } from '@shared/types'

/**
 * Turning Word, Excel and PowerPoint files into text, on your Mac. No model reads them directly,
 * so they always go as text. Each is a zip of XML files: Word becomes Markdown-ish text (headings,
 * lists, tables), each Excel sheet becomes CSV under its name, and each slide its text and notes.
 * Pictures and formatting are left out. See docs/concepts/context.md.
 */

export interface ReadDocument {
  info: DocumentInfo
  text: string
}

/** A zip can say it's small and unpack to gigabytes, so stop well before that. */
const MAX_UNPACKED = 64 * 1024 * 1024
/** About 250K tokens: more than any model reads. Past it, the rest is left out, and the text says so. */
const MAX_TEXT = 1_000_000

/** Reads an Office file's text. Throws a sentence to show you for one that's broken or locked. */
export function readDocument(name: string, format: DocumentFormat, data: Uint8Array): ReadDocument {
  let files: Record<string, Uint8Array>
  try {
    let unpacked = 0
    files = unzipSync(data, {
      filter: (file) => {
        unpacked += file.originalSize
        if (unpacked > MAX_UNPACKED) throw new Error('Too big unpacked')
        return file.name.endsWith('.xml') || file.name.endsWith('.rels')
      },
    })
  } catch (error) {
    // A password-protected Office file isn't a zip at all.
    throw new Error(
      `${name} couldn’t be read as a ${DOCUMENT_FORMATS[format].name} file. If it has a password, remove it first.`,
      {
        cause: error,
      },
    )
  }
  const xml = (path: string): string | null => (files[path] ? new TextDecoder().decode(files[path]) : null)
  const read = format === 'word' ? readWord(xml) : format === 'excel' ? readExcel(xml) : readPowerPoint(xml)
  if (!read) throw new Error(`${name} couldn’t be read as a ${DOCUMENT_FORMATS[format].name} file.`)
  const full = read.text.trim()
  const text =
    full.length > MAX_TEXT ? `${full.slice(0, MAX_TEXT)}\n\n[The rest of ${name} is left out: it's too long.]` : full
  return {
    info: { format, chars: full.length, words: full.match(/[\p{L}\p{N}]+/gu)?.length ?? 0, parts: read.parts },
    text,
  }
}

type Xml = (path: string) => string | null

interface Tag {
  name: string
  attributes: Record<string, string>
}

/** Walks an XML file, calling back with each tag's local name (`w:p` is `p`) and the text. */
function walk(
  source: string,
  on: { open?: (tag: Tag) => void; close?: (name: string) => void; text?: (text: string) => void },
): void {
  const parser = new SaxesParser()
  const local = (name: string): string => name.slice(name.indexOf(':') + 1)
  parser.on('opentag', (tag) => {
    const attributes: Record<string, string> = {}
    for (const [key, value] of Object.entries(tag.attributes)) attributes[local(key)] = String(value)
    on.open?.({ name: local(tag.name), attributes })
    if (tag.isSelfClosing) on.close?.(local(tag.name))
  })
  parser.on('closetag', (tag) => {
    if (!tag.isSelfClosing) on.close?.(local(tag.name))
  })
  parser.on('text', (text) => on.text?.(text))
  parser.write(source).close()
}

/** A file's relationships: which file each `r:id` points at, as a path from the zip's root. */
function relationships(xml: Xml, from: string): Map<string, string> {
  const dir = from.slice(0, from.lastIndexOf('/'))
  const rels = xml(`${dir}/_rels/${from.slice(dir.length + 1)}.rels`)
  const targets = new Map<string, string>()
  if (!rels) return targets
  walk(rels, {
    open: (tag) => {
      const { Id: id, Target: target } = tag.attributes
      if (tag.name !== 'Relationship' || !id || !target) return
      targets.set(id, target.startsWith('/') ? target.slice(1) : resolve(dir, target))
    },
  })
  return targets
}

/** `word` + `../media/a.png` is `media/a.png`. */
function resolve(dir: string, target: string): string {
  const parts = dir.split('/').filter(Boolean)
  for (const part of target.split('/')) {
    if (part === '..') parts.pop()
    else if (part !== '.') parts.push(part)
  }
  return parts.join('/')
}

// Word -------------------------------------------------------------------------------------------

/**
 * Paragraphs in order, headings as `#`, list items as `-`, and tables as Markdown tables, which
 * models read well. Text boxes, headers, footers and footnotes are left out.
 */
function readWord(xml: Xml): { text: string; parts: number } | null {
  const source = xml('word/document.xml')
  if (!source) return null
  const blocks: string[] = []
  /** The paragraph being read: its text, style and whether it's in a list. */
  let paragraph: { text: string; style: string; list: boolean } | null = null
  let inText = false
  /** In a run of text (`w:r`), where `w:tab` is a tab rather than a tab stop's setting. */
  let inRun = false
  /** Tables being read, innermost last: rows of cells. */
  const tables: string[][][] = []

  const finishParagraph = (): void => {
    if (!paragraph) return
    const text = paragraph.text.trim()
    const level = /^heading\s?(\d)$/i.exec(paragraph.style)?.[1] ?? (/^title$/i.test(paragraph.style) ? '1' : null)
    const row = tables.at(-1)?.at(-1)
    if (row && row.length > 0) {
      // A cell's paragraphs share it, a line each.
      if (text) row[row.length - 1] = row.at(-1) ? `${row.at(-1)}\n${text}` : text
    } else if (text) {
      blocks.push(level ? `${'#'.repeat(Number(level))} ${text}` : paragraph.list ? `- ${text}` : text)
    }
    paragraph = null
  }

  walk(source, {
    open: ({ name, attributes }) => {
      if (name === 'p') {
        finishParagraph()
        paragraph = { text: '', style: '', list: false }
      } else if (name === 'pStyle' && paragraph) paragraph.style = attributes.val ?? ''
      else if (name === 'numPr' && paragraph) paragraph.list = true
      else if (name === 'r') inRun = true
      else if (name === 't') inText = true
      else if (name === 'tab' && paragraph && inRun) paragraph.text += '\t'
      else if ((name === 'br' || name === 'cr') && paragraph) paragraph.text += '\n'
      else if (name === 'tbl') {
        finishParagraph()
        tables.push([])
      } else if (name === 'tr') tables.at(-1)?.push([])
      else if (name === 'tc') tables.at(-1)?.at(-1)?.push('')
    },
    close: (name) => {
      if (name === 't') inText = false
      else if (name === 'r') inRun = false
      else if (name === 'p') finishParagraph()
      else if (name === 'tbl') {
        const table = tables.pop()!
        const text = markdownTable(table)
        const row = tables.at(-1)?.at(-1)
        // A table inside a cell goes into that cell, on one line.
        if (row && row.length > 0) row[row.length - 1] = `${row.at(-1)} ${text.replace(/\n/g, ' ')}`.trim()
        else if (text) blocks.push(text)
      }
    },
    text: (text) => {
      if (inText && paragraph) paragraph.text += text
    },
  })
  return { text: blocks.join('\n\n'), parts: 0 }
}

function markdownTable(rows: string[][]): string {
  const cells = rows.map((row) => row.map((cell) => cell.replace(/\|/g, '\\|').replace(/\n/g, ' ')))
  if (cells.length === 0) return ''
  const width = Math.max(...cells.map((row) => row.length))
  const line = (row: string[]): string => `| ${Array.from({ length: width }, (_, i) => row[i] ?? '').join(' | ')} |`
  return [line(cells[0]!), line(Array(width).fill('---')), ...cells.slice(1).map(line)].join('\n')
}

// Excel ------------------------------------------------------------------------------------------

/** Each sheet as CSV under `## Sheet: name`, with dates as dates and formulas as their values. */
function readExcel(xml: Xml): { text: string; parts: number } | null {
  const workbook = xml('xl/workbook.xml')
  if (!workbook) return null
  const sheets: { name: string; id: string }[] = []
  let date1904 = false
  walk(workbook, {
    open: ({ name, attributes }) => {
      if (name === 'sheet' && attributes.id) sheets.push({ name: attributes.name ?? 'Sheet', id: attributes.id })
      if (name === 'workbookPr') date1904 = attributes.date1904 === '1' || attributes.date1904 === 'true'
    },
  })
  const targets = relationships(xml, 'xl/workbook.xml')
  const strings = sharedStrings(xml('xl/sharedStrings.xml'))
  const dateStyles = dateStyleIndexes(xml('xl/styles.xml'))
  const out = sheets.map((sheet) => {
    const path = targets.get(sheet.id)
    const source = path ? xml(path) : null
    const rows = source ? sheetRows(source, strings, dateStyles, date1904) : []
    return `## Sheet: ${sheet.name}\n${rows.map((row) => row.map(csvCell).join(',')).join('\n')}`.trim()
  })
  return { text: out.join('\n\n'), parts: sheets.length }
}

/** The workbook's strings, which cells point at by index. Phonetic guides (`rPh`) are left out. */
function sharedStrings(source: string | null): string[] {
  const strings: string[] = []
  if (!source) return strings
  let current: string | null = null
  let inText = false
  let inPhonetic = false
  walk(source, {
    open: ({ name }) => {
      if (name === 'si') current = ''
      else if (name === 'rPh') inPhonetic = true
      else if (name === 't') inText = true
    },
    close: (name) => {
      if (name === 'si') strings.push(current ?? '')
      else if (name === 'rPh') inPhonetic = false
      else if (name === 't') inText = false
    },
    text: (text) => {
      if (inText && !inPhonetic && current !== null) current += text
    },
  })
  return strings
}

/** Excel's built-in number formats that show a date or time. */
const BUILT_IN_DATES = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47])

/** Which cell styles (`s` on a cell) show their number as a date. */
function dateStyleIndexes(source: string | null): Set<number> {
  const dates = new Set<number>()
  if (!source) return dates
  const custom = new Map<number, string>()
  let inCellStyles = false
  let index = 0
  walk(source, {
    open: ({ name, attributes }) => {
      if (name === 'numFmt') custom.set(Number(attributes.numFmtId), attributes.formatCode ?? '')
      else if (name === 'cellXfs') inCellStyles = true
      else if (name === 'xf' && inCellStyles) {
        const id = Number(attributes.numFmtId ?? 0)
        // A custom format is a date if it has day, month or year codes outside quotes and brackets.
        const code = (custom.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]/g, '')
        if (BUILT_IN_DATES.has(id) || /[dy]|m(?!.*s)/i.test(code)) dates.add(index)
        index++
      }
    },
    close: (name) => {
      if (name === 'cellXfs') inCellStyles = false
    },
  })
  return dates
}

function sheetRows(source: string, strings: string[], dateStyles: Set<number>, date1904: boolean): string[][] {
  const rows: string[][] = []
  let row: string[] | null = null
  let cell: { column: number; type: string; style: number } | null = null
  let value = ''
  let inValue = false
  walk(source, {
    open: ({ name, attributes }) => {
      if (name === 'row') {
        row = []
        const number = Number(attributes.r)
        // Rows can be skipped when empty; keep them as blank lines so row numbers still line up.
        while (number && rows.length < number - 1) rows.push([])
      } else if (name === 'c' && row) {
        cell = {
          column: columnIndex(attributes.r, row.length),
          type: attributes.t ?? 'n',
          style: Number(attributes.s ?? 0),
        }
        value = ''
      } else if ((name === 'v' || name === 't') && cell) inValue = true
    },
    close: (name) => {
      if (name === 'v' || name === 't') inValue = false
      else if (name === 'c' && cell && row) {
        while (row.length < cell.column) row.push('')
        row[cell.column] = cellText(cell.type, value, strings, dateStyles.has(cell.style), date1904)
        cell = null
      } else if (name === 'row' && row) {
        rows.push(row)
        row = null
      }
    },
    text: (text) => {
      if (inValue) value += text
    },
  })
  // Trailing empty cells and rows add nothing.
  for (const r of rows) while (r.length > 0 && r.at(-1) === '') r.pop()
  while (rows.length > 0 && rows.at(-1)!.length === 0) rows.pop()
  return rows
}

/** `C7` is column 2. A cell without a reference follows the one before it. */
function columnIndex(reference: string | undefined, next: number): number {
  const letters = reference ? /^[A-Z]+/i.exec(reference)?.[0] : undefined
  if (!letters) return next
  return [...letters.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
}

function cellText(type: string, value: string, strings: string[], isDate: boolean, date1904: boolean): string {
  if (type === 's') return strings[Number(value)] ?? ''
  if (type === 'b') return value === '1' ? 'TRUE' : 'FALSE'
  if (type !== 'n' || !isDate || value === '') return value
  return excelDate(Number(value), date1904)
}

/** An Excel date serial as `2024-03-01`, or `2024-03-01 14:30` when it has a time. */
function excelDate(serial: number, date1904: boolean): string {
  // Day 0 is 30 December 1899 (Excel counts 1900 as a leap year, which this skips past), or 1 January 1904.
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30)
  const date = new Date(epoch + Math.round(serial * 86_400_000))
  const day = date.toISOString().slice(0, 10)
  const time = date.toISOString().slice(11, 16)
  return serial % 1 === 0 ? day : serial < 1 ? time : `${day} ${time}`
}

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

// PowerPoint -------------------------------------------------------------------------------------

/** Each slide's text in order under `## Slide N`, then its speaker notes. */
function readPowerPoint(xml: Xml): { text: string; parts: number } | null {
  const presentation = xml('ppt/presentation.xml')
  if (!presentation) return null
  const ids: string[] = []
  walk(presentation, {
    open: ({ name, attributes }) => {
      if (name === 'sldId' && attributes.id && attributes.id.startsWith('rId')) ids.push(attributes.id)
    },
  })
  const targets = relationships(xml, 'ppt/presentation.xml')
  const slides = ids.flatMap((id) => {
    const path = targets.get(id)
    return path && xml(path) ? [path] : []
  })
  const out = slides.map((path, i) => {
    const text = slideText(xml(path)!)
    const notesPath = [...relationships(xml, path).values()].find((target) => target.includes('notesSlide'))
    const notes = notesPath && xml(notesPath) ? slideText(xml(notesPath)!) : ''
    return [`## Slide ${i + 1}`, text, notes && `Notes: ${notes}`].filter(Boolean).join('\n')
  })
  return { text: out.join('\n\n'), parts: slides.length }
}

/** A slide's paragraphs, one a line. Field codes like the slide number (`a:fld`) are left out. */
function slideText(source: string): string {
  const lines: string[] = []
  let line: string | null = null
  let inText = false
  let inField = false
  walk(source, {
    open: ({ name }) => {
      if (name === 'p') line = ''
      else if (name === 'fld') inField = true
      else if (name === 't') inText = true
      else if (name === 'br' && line !== null) line += '\n'
    },
    close: (name) => {
      if (name === 't') inText = false
      else if (name === 'fld') inField = false
      else if (name === 'p' && line !== null) {
        if (line.trim()) lines.push(line.trim())
        line = null
      }
    },
    text: (text) => {
      if (inText && !inField && line !== null) line += text
    },
  })
  return lines.join('\n')
}
