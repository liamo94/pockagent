import { createHash } from 'node:crypto'
import { DOCUMENT_FORMATS, type DocumentFormat } from '@shared/documents'
import type { DocumentInfo } from '@shared/types'
import { chartText } from './office-charts'
import { relationships, TooBig, unzip, walk, type Xml } from './office-files'
import { keepPictures, pictureMark, type FoundPicture } from './office-pictures'

/**
 * Turning Word, Excel and PowerPoint files into text, on your Mac. No model reads them directly,
 * so they always go as text. Each is a zip of XML files: Word becomes Markdown-ish text (headings,
 * lists, tables), each Excel sheet becomes CSV under its name, and each slide its text and notes.
 * Word's and PowerPoint's charts become tables of their numbers (office-charts.ts), and their
 * pictures are noted where they sat, for models that see to get them (office-pictures.ts, 8.10).
 * Formatting is left out. See docs/concepts/context.md.
 */

export interface ReadDocument {
  info: DocumentInfo
  text: string
}

/**
 * The most XML an Office file can unpack to, all its parts together. A big spreadsheet can be ten
 * times its zipped size, and a zip bomb far more, so it's the bytes actually unpacked that count,
 * not the sizes the zip claims.
 */
export const MAX_UNPACKED = 64 * 1024 * 1024
/** About 250K tokens: more than any model reads. Past it, the rest is left out, and the text says so. */
const MAX_TEXT = 1_000_000

/** The last few read, by their bytes: a saved prompt's files are read for the chip, then again to send. */
const recent = new Map<string, ReadDocument>()
const KEEP = 8

/** "a Word file", "an Excel file". */
const fileOf = (format: DocumentFormat): string =>
  `${format === 'excel' ? 'an' : 'a'} ${DOCUMENT_FORMATS[format].name} file`

/** Reads an Office file's text. Throws a sentence to show you for one that's broken, locked or too big. */
export function readDocument(name: string, format: DocumentFormat, data: Uint8Array): ReadDocument {
  const key = `${format}:${createHash('sha1').update(data).digest('hex')}`
  const cached = recent.get(key)
  if (cached) return cached
  let files: Record<string, Uint8Array>
  try {
    // Pictures aren't unpacked here: keepPictures looks at the ones the text points at.
    files = unzip(data, (file) => file.endsWith('.xml') || file.endsWith('.rels'), MAX_UNPACKED)
  } catch (error) {
    if (error instanceof TooBig) {
      throw new Error(`${name} is too big to read: its text unpacks to more than 64 MB.`, { cause: error })
    }
    // A password-protected Office file isn't a zip at all.
    throw new Error(`${name} couldn’t be read as ${fileOf(format)}. If it has a password, remove it first.`, {
      cause: error,
    })
  }
  const xml = (path: string): string | null => (files[path] ? new TextDecoder().decode(files[path]) : null)
  const read = format === 'word' ? readWord(xml) : format === 'excel' ? readExcel(xml) : readPowerPoint(xml)
  if (!read) throw new Error(`${name} couldn’t be read as ${fileOf(format)}.`)
  const placed = read.found
    ? keepPictures(read.text.trim(), read.found, data)
    : { text: read.text.trim(), pictures: undefined }
  const pictures = placed.pictures?.filter((p) => p.at <= MAX_TEXT)
  const done = documentRead(name, format, placed.text, read.parts, pictures && { pictures, charts: read.charts ?? 0 })
  recent.set(key, done)
  if (recent.size > KEEP) recent.delete(recent.keys().next().value!)
  return done
}

/**
 * Any document's text as it's kept, with what's in it: cut after MAX_TEXT, saying so, and its
 * words counted. `extra` adds to its info: pictures and charts, or that it's text only.
 */
export function documentRead(
  name: string,
  format: DocumentFormat,
  full: string,
  parts: number,
  extra: Partial<DocumentInfo> = {},
): ReadDocument {
  const text =
    full.length > MAX_TEXT ? `${full.slice(0, MAX_TEXT)}\n\n[The rest of ${name} is left out: it's too long.]` : full
  return {
    info: { format, chars: full.length, words: full.match(/[\p{L}\p{N}]+/gu)?.length ?? 0, parts, ...extra },
    text,
  }
}

/** What a reader found: the text, its slides or sheets, and for Word and PowerPoint its pictures and charts. */
interface Read {
  text: string
  parts: number
  /** Pictures in the order they sat, each marked in the text with `pictureMark`. */
  found?: FoundPicture[]
  charts?: number
}

// Word -------------------------------------------------------------------------------------------

/**
 * A paragraph being read: its text, style, whether it's in a list, the text boxes in it, and the
 * pictures and charts in it, which go after it (after its table, in a table).
 */
interface WordParagraph {
  text: string
  style: string
  list: boolean
  boxes: string[]
  after: string[]
}

/**
 * Paragraphs in order, headings as `#`, list items as `-`, and tables as Markdown tables, which
 * models read well. A text box's text goes after the paragraph it sits in, since it's anchored
 * there in the middle of the paragraph's own text, and so do its pictures and charts. Headers,
 * footers and footnotes are left out.
 */
function readWord(xml: Xml): Read | null {
  const source = xml('word/document.xml')
  if (!source) return null
  const targets = relationships(xml, 'word/document.xml')
  const found: FoundPicture[] = []
  let charts = 0
  let blocks: string[] = []
  let paragraph: WordParagraph | null = null
  let inText = false
  /** In a run of text (`w:r`), where `w:tab` is a tab rather than a tab stop's setting. */
  let inRun = false
  /** Tables being read, innermost last: rows of cells. */
  let tables: string[][][] = []
  /** Pictures and charts met in a table, which go after it. */
  let afterTable: string[] = []
  /** The alt text of the picture or chart being read. */
  let alt: string | undefined
  /** What a text box interrupted, to go back to at its end, innermost last. */
  const outside: {
    blocks: string[]
    paragraph: WordParagraph | null
    inText: boolean
    inRun: boolean
    tables: string[][][]
    afterTable: string[]
  }[] = []

  /** A picture or chart, after the paragraph it's in, or the table, or where it is. */
  const place = (block: string): void => {
    if (paragraph) paragraph.after.push(block)
    else if (tables.length > 0) afterTable.push(block)
    else blocks.push(block)
  }
  const picture = (id: string | undefined): void => {
    const path = id && targets.get(id)
    if (path) place(pictureMark(found, { path, alt }))
  }

  /** Text that goes in the table cell being read, if any: a line each. Else false. */
  const addToCell = (text: string): boolean => {
    const row = tables.at(-1)?.at(-1)
    if (!row || row.length === 0) return false
    if (text) row[row.length - 1] = row.at(-1) ? `${row.at(-1)}\n${text}` : text
    return true
  }

  const finishParagraph = (): void => {
    if (!paragraph) return
    const text = paragraph.text.trim()
    const level = /^heading\s?(\d)$/i.exec(paragraph.style)?.[1] ?? (/^title$/i.test(paragraph.style) ? '1' : null)
    // A cell's paragraphs share it, a line each.
    if (!addToCell(text) && text) {
      blocks.push(level ? `${'#'.repeat(Number(level))} ${text}` : paragraph.list ? `- ${text}` : text)
    }
    for (const box of paragraph.boxes) if (!addToCell(box)) blocks.push(box)
    if (tables.length > 0) afterTable.push(...paragraph.after)
    else blocks.push(...paragraph.after)
    paragraph = null
  }

  walk(source, {
    open: ({ name, attributes, relationship }) => {
      if (name === 'txbxContent') {
        outside.push({ blocks, paragraph, inText, inRun, tables, afterTable })
        blocks = []
        paragraph = null
        inText = inRun = false
        tables = []
        afterTable = []
      } else if (name === 'p') {
        finishParagraph()
        paragraph = { text: '', style: '', list: false, boxes: [], after: [] }
      } else if (name === 'drawing' || name === 'pict') alt = undefined
      else if (name === 'docPr' || name === 'cNvPr' || name === 'shape') alt = altText(attributes) ?? alt
      else if (name === 'blip') picture(attributes.embed)
      // A picture in Word's older form.
      else if (name === 'imagedata') picture(relationship)
      else if (name === 'chart' && relationship) {
        const path = targets.get(relationship)
        place(chartText(path ? xml(path) : null, '', alt))
        charts++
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
      else if (name === 'txbxContent') {
        finishParagraph()
        // A text box's pictures and charts go with its text, after its own table if it has one.
        const box = [...blocks, ...afterTable].join('\n\n')
        ;({ blocks, paragraph, inText, inRun, tables, afterTable } = outside.pop()!)
        if (box && paragraph) paragraph.boxes.push(box)
        else if (box && !addToCell(box)) blocks.push(box)
      } else if (name === 'tbl') {
        const table = tables.pop()!
        const text = markdownTable(table)
        const row = tables.at(-1)?.at(-1)
        // A table inside a cell goes into that cell, on one line.
        if (row && row.length > 0) row[row.length - 1] = `${row.at(-1)} ${text.replace(/\n/g, ' ')}`.trim()
        else if (text) blocks.push(text)
        if (tables.length === 0) {
          blocks.push(...afterTable)
          afterTable = []
        }
      }
    },
    text: (text) => {
      if (inText && paragraph) paragraph.text += text
    },
  })
  finishParagraph()
  return { text: [...blocks, ...afterTable].join('\n\n'), parts: 0, found, charts }
}

/**
 * A picture's or chart's alt text (`descr`, else `title`; `alt` in Word's older form), on one
 * line. Older PowerPoint put the picture's file name there, which says nothing, so that's left out.
 */
function altText(attributes: Record<string, string>): string | undefined {
  const text = (attributes.descr || attributes.title || attributes.alt || '').replace(/\s+/g, ' ').trim()
  if (!text || /^[^/\\]{1,100}\.(png|jpe?g|gif|bmp|tiff?|emf|wmf|svg|webp|heic)$/i.test(text)) return undefined
  return text.length > 200 ? `${text.slice(0, 199)}…` : text
}

export function markdownTable(rows: string[][]): string {
  const cells = rows.map((row) => row.map((cell) => cell.replace(/\|/g, '\\|').replace(/\n/g, ' ')))
  if (cells.length === 0) return ''
  const width = Math.max(...cells.map((row) => row.length))
  const line = (row: string[]): string => `| ${Array.from({ length: width }, (_, i) => row[i] ?? '').join(' | ')} |`
  return [line(cells[0]!), line(Array(width).fill('---')), ...cells.slice(1).map(line)].join('\n')
}

// Excel ------------------------------------------------------------------------------------------

/** Each sheet as CSV under `## Sheet: name`, with dates as dates and formulas as their values. */
function readExcel(xml: Xml): Read | null {
  const workbook = xml('xl/workbook.xml')
  if (!workbook) return null
  const sheets: { name: string; id: string }[] = []
  let date1904 = false
  walk(workbook, {
    open: ({ name, attributes, relationship }) => {
      if (name === 'sheet' && relationship) sheets.push({ name: attributes.name ?? 'Sheet', id: relationship })
      if (name === 'workbookPr') date1904 = attributes.date1904 === '1' || attributes.date1904 === 'true'
    },
  })
  const targets = relationships(xml, 'xl/workbook.xml')
  const strings = sharedStrings(xml('xl/sharedStrings.xml'))
  const dateStyles = dateStyleIndexes(xml('xl/styles.xml'))
  const out = sheets.flatMap((sheet) => {
    const path = targets.get(sheet.id)
    const source = path ? xml(path) : null
    const rows = source ? sheetRows(source, strings, dateStyles, date1904) : []
    // Numbers adds a sheet saying the file was exported from it (Read with Numbers, 8.11).
    if (sheet.name === 'Export Summary' && rows.flat().some((cell) => cell.startsWith(NUMBERS_SUMMARY))) return []
    return [`## Sheet: ${sheet.name}\n${rows.map((row) => row.map(csvCell).join(',')).join('\n')}`.trim()]
  })
  return { text: out.join('\n\n'), parts: out.length }
}

/** How the sheet Numbers adds to a file it exports starts, in English. */
const NUMBERS_SUMMARY = 'This document was exported from Numbers.'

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

/**
 * Excel's built-in number formats that show a date or time. Not 46, `[h]:mm:ss`: that's a length
 * of time, which reads better as its number of days than as a date.
 */
const BUILT_IN_DATES = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 47])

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
        if (BUILT_IN_DATES.has(id) || isDateFormat(custom.get(id) ?? '')) dates.add(index)
        index++
      }
    },
    close: (name) => {
      if (name === 'cellXfs') inCellStyles = false
    },
  })
  return dates
}

/**
 * Whether a custom number format shows a date or a time: a day, month, year, hour, minute or
 * second code outside quotes (`"Due"`), brackets (`[Red]`, `[$€-2]`) and escaped characters
 * (`\m`, or `_)` and `* `, which pad). A length of time (`[h]:mm`) isn't one.
 */
export function isDateFormat(code: string): boolean {
  if (/\[(h+|m+|s+)\]/i.test(code)) return false
  return /[dmyhs]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|[\\_*]./g, ''))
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

/**
 * An Excel date serial as `2024-03-01`, or `2024-03-01 14:30` when it has a time, with seconds
 * when there are any (`14:30:15`). A time alone (below 1) is just the time.
 */
function excelDate(serial: number, date1904: boolean): string {
  // Day 0 is 30 December 1899 (Excel counts 1900 as a leap year, which this skips past), or 1 January 1904.
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30)
  const date = new Date(epoch + Math.round(serial * 86_400_000))
  const day = date.toISOString().slice(0, 10)
  const time = date.toISOString().slice(11, date.getUTCSeconds() ? 19 : 16)
  return serial % 1 === 0 ? day : serial < 1 ? time : `${day} ${time}`
}

export function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

// PowerPoint -------------------------------------------------------------------------------------

/**
 * Each slide's text in order under `## Slide N`, with its pictures and charts where they sit among
 * its shapes, then its speaker notes.
 */
function readPowerPoint(xml: Xml): Read | null {
  const presentation = xml('ppt/presentation.xml')
  if (!presentation) return null
  const ids: string[] = []
  walk(presentation, {
    open: ({ name, relationship }) => {
      if (name === 'sldId' && relationship) ids.push(relationship)
    },
  })
  const targets = relationships(xml, 'ppt/presentation.xml')
  const slides = ids.flatMap((id) => {
    const path = targets.get(id)
    return path && xml(path) ? [path] : []
  })
  const found: FoundPicture[] = []
  let charts = 0
  const out = slides.map((path, i) => {
    const targets = relationships(xml, path)
    const slide = { number: i + 1, targets, xml, found, charted: () => charts++ }
    const text = slideText(xml(path)!, slide)
    const notesPath = [...targets.values()].find((target) => target.includes('notesSlide'))
    const notes = notesPath && xml(notesPath) ? slideText(xml(notesPath)!) : ''
    return [`## Slide ${i + 1}`, text, notes && `Notes: ${notes}`].filter(Boolean).join('\n')
  })
  return { text: out.join('\n\n'), parts: slides.length, found, charts }
}

/**
 * A slide's paragraphs, one a line, and its pictures and charts on lines of their own where they
 * sit among its shapes (`slide`; notes have none). Field codes like the slide number (`a:fld`)
 * are left out, and so is a picture behind the slide (`p:bg`), as it's decoration.
 */
function slideText(
  source: string,
  slide?: { number: number; targets: Map<string, string>; xml: Xml; found: FoundPicture[]; charted: () => void },
): string {
  const lines: string[] = []
  let line: string | null = null
  let inText = false
  let inField = false
  let inBackground = false
  /** The alt text of the shape being read. */
  let alt: string | undefined
  walk(source, {
    open: ({ name, attributes, relationship }) => {
      if (name === 'p') line = ''
      else if (name === 'bg') inBackground = true
      else if (name === 'cNvPr') alt = altText(attributes)
      else if (name === 'blip' && slide && !inBackground) {
        const path = attributes.embed && slide.targets.get(attributes.embed)
        if (path) lines.push(pictureMark(slide.found, { path, alt, slide: slide.number }))
      } else if (name === 'chart' && relationship && slide) {
        const path = slide.targets.get(relationship)
        lines.push(chartText(path ? slide.xml(path) : null, `, slide ${slide.number}`, alt))
        slide.charted()
      } else if (name === 'fld') inField = true
      else if (name === 't') inText = true
      else if (name === 'br' && line !== null) line += '\n'
    },
    close: (name) => {
      if (name === 't') inText = false
      else if (name === 'bg') inBackground = false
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
