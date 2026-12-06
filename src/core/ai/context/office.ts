import { createHash } from 'node:crypto'
import { Unzip, UnzipInflate } from 'fflate'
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
    files = unzipXml(data)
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
  const full = read.text.trim()
  const text =
    full.length > MAX_TEXT ? `${full.slice(0, MAX_TEXT)}\n\n[The rest of ${name} is left out: it's too long.]` : full
  const done: ReadDocument = {
    info: { format, chars: full.length, words: full.match(/[\p{L}\p{N}]+/gu)?.length ?? 0, parts: read.parts },
    text,
  }
  recent.set(key, done)
  if (recent.size > KEEP) recent.delete(recent.keys().next().value!)
  return done
}

class TooBig extends Error {}

/** How much of the zip goes in at a time, so a file that unpacks hugely is stopped soon after the limit. */
const SLICE = 16 * 1024

/**
 * The zip's XML files (and `.rels`, which are XML too), unpacked. Pictures are skipped without
 * unpacking. Throws TooBig once more than MAX_UNPACKED has come out, counting what really did:
 * the sizes in a zip's headers can lie.
 */
function unzipXml(data: Uint8Array): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {}
  let unpacked = 0
  let found = false
  const unzip = new Unzip((file) => {
    found = true
    if (!file.name.endsWith('.xml') && !file.name.endsWith('.rels')) return
    const chunks: Uint8Array[] = []
    file.ondata = (error, chunk, final) => {
      if (error) throw error
      unpacked += chunk.length
      if (unpacked > MAX_UNPACKED) throw new TooBig()
      chunks.push(chunk)
      if (final) files[file.name] = join(chunks)
    }
    file.start()
  })
  unzip.register(UnzipInflate)
  for (let at = 0; at < data.length; at += SLICE) {
    unzip.push(data.subarray(at, at + SLICE), at + SLICE >= data.length)
  }
  if (!found) throw new Error('Not a zip')
  return files
}

function join(chunks: Uint8Array[]): Uint8Array {
  if (chunks.length === 1) return chunks[0]!
  const out = new Uint8Array(chunks.reduce((total, c) => total + c.length, 0))
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}

type Xml = (path: string) => string | null

interface Tag {
  name: string
  /** By local name: `w:val` is `val`. */
  attributes: Record<string, string>
  /**
   * A prefixed `id` (`r:id`): which relationship the tag points at. Kept apart, since a slide's
   * `<p:sldId id="256" r:id="rId2">` has both.
   */
  relationship?: string
}

/**
 * Walks an XML file, calling back with each tag's local name (`w:p` is `p`) and the text. What's
 * in `mc:Fallback` is skipped: newer content (a text box, an equation) is saved twice, once as it
 * is and once as a fallback for older apps, so reading both would say it twice.
 */
function walk(
  source: string,
  on: { open?: (tag: Tag) => void; close?: (name: string) => void; text?: (text: string) => void },
): void {
  const parser = new SaxesParser()
  const local = (name: string): string => name.slice(name.indexOf(':') + 1)
  let fallback = 0
  const open = (tag: Tag): void => {
    if (tag.name === 'Fallback') fallback++
    else if (!fallback) on.open?.(tag)
  }
  const close = (name: string): void => {
    if (name === 'Fallback') fallback--
    else if (!fallback) on.close?.(name)
  }
  parser.on('opentag', (tag) => {
    const attributes: Record<string, string> = {}
    let relationship: string | undefined
    for (const [key, value] of Object.entries(tag.attributes)) {
      if (local(key) === 'id' && key.includes(':')) relationship = String(value)
      else attributes[local(key)] = String(value)
    }
    open({ name: local(tag.name), attributes, relationship })
    if (tag.isSelfClosing) close(local(tag.name))
  })
  parser.on('closetag', (tag) => {
    if (!tag.isSelfClosing) close(local(tag.name))
  })
  parser.on('text', (text) => {
    if (!fallback) on.text?.(text)
  })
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

/** A paragraph being read: its text, style, whether it's in a list, and the text boxes in it. */
interface WordParagraph {
  text: string
  style: string
  list: boolean
  boxes: string[]
}

/**
 * Paragraphs in order, headings as `#`, list items as `-`, and tables as Markdown tables, which
 * models read well. A text box's text goes after the paragraph it sits in, since it's anchored
 * there in the middle of the paragraph's own text. Headers, footers and footnotes are left out.
 */
function readWord(xml: Xml): { text: string; parts: number } | null {
  const source = xml('word/document.xml')
  if (!source) return null
  let blocks: string[] = []
  let paragraph: WordParagraph | null = null
  let inText = false
  /** In a run of text (`w:r`), where `w:tab` is a tab rather than a tab stop's setting. */
  let inRun = false
  /** Tables being read, innermost last: rows of cells. */
  let tables: string[][][] = []
  /** What a text box interrupted, to go back to at its end, innermost last. */
  const outside: {
    blocks: string[]
    paragraph: WordParagraph | null
    inText: boolean
    inRun: boolean
    tables: string[][][]
  }[] = []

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
    paragraph = null
  }

  walk(source, {
    open: ({ name, attributes }) => {
      if (name === 'txbxContent') {
        outside.push({ blocks, paragraph, inText, inRun, tables })
        blocks = []
        paragraph = null
        inText = inRun = false
        tables = []
      } else if (name === 'p') {
        finishParagraph()
        paragraph = { text: '', style: '', list: false, boxes: [] }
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
        const box = blocks.join('\n\n')
        ;({ blocks, paragraph, inText, inRun, tables } = outside.pop()!)
        if (box && paragraph) paragraph.boxes.push(box)
        else if (box && !addToCell(box)) blocks.push(box)
      } else if (name === 'tbl') {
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
    open: ({ name, attributes, relationship }) => {
      if (name === 'sheet' && relationship) sheets.push({ name: attributes.name ?? 'Sheet', id: relationship })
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
    open: ({ name, relationship }) => {
      if (name === 'sldId' && relationship) ids.push(relationship)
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
