import type { DocumentFormat } from '@shared/documents'
import { csvCell, documentRead, markdownTable, MAX_UNPACKED, type ReadDocument } from './office'
import { TooBig, unzip, walk } from './office-files'

/**
 * OpenDocument files (8.11): LibreOffice's and Google Docs' downloads, `.odt`, `.ods` and `.odp`.
 * Like Office's, each is a zip of XML, all of it in `content.xml`, so they're read the same way and
 * come out the same: text as Markdown, each sheet as CSV, each slide's text and notes. Pictures
 * are left out for now. See docs/concepts/context.md.
 */

/** Past this many, repeated rows or columns are empty filler (a sheet "repeats" its blank rows to the end). */
const MAX_REPEAT = 1000

const kind = (format: DocumentFormat): string =>
  format === 'excel' ? 'a spreadsheet' : format === 'powerpoint' ? 'a presentation' : 'a text document'

/** Reads an OpenDocument file. Throws a sentence to show you for one that's broken, locked or too big. */
export function readOdf(name: string, format: DocumentFormat, data: Uint8Array): ReadDocument {
  let files: Record<string, Uint8Array>
  try {
    files = unzip(data, (file) => file === 'content.xml' || file === 'META-INF/manifest.xml', MAX_UNPACKED)
  } catch (error) {
    if (error instanceof TooBig) {
      throw new Error(`${name} is too big to read: its text unpacks to more than 64 MB.`, { cause: error })
    }
    throw new Error(`${name} couldn’t be read as an OpenDocument file.`, { cause: error })
  }
  const text = (path: string): string | null => (files[path] ? new TextDecoder().decode(files[path]) : null)
  // A file with a password keeps its parts encrypted, and says so in its manifest.
  if (text('META-INF/manifest.xml')?.includes('encryption-data')) {
    throw new Error(`${name} has a password. Remove it first, then attach it again.`)
  }
  const content = text('content.xml')
  if (!content) throw new Error(`${name} couldn’t be read as ${kind(format)}.`)
  try {
    const read =
      format === 'excel' ? readSheets(content) : format === 'powerpoint' ? readSlides(content) : readText(content)
    return documentRead(name, format, read.text.trim(), read.parts)
  } catch (error) {
    throw new Error(`${name} couldn’t be read as ${kind(format)}.`, { cause: error })
  }
}

/** A paragraph or heading being read, and the text boxes and nested paragraphs to go after it. */
interface Paragraph {
  text: string
  /** A heading's level, or 0. */
  level: number
  /** How deep in lists it is, or 0. */
  list: number
  after: string[]
}

/** What's skipped with everything in it: comments, footnotes and deleted tracked changes. */
const SKIPPED = new Set(['annotation', 'note', 'tracked-changes'])

/**
 * Paragraphs in order, headings as `#`, list items as `-` (indented when nested), and tables as
 * Markdown tables, as Word's are (office.ts). Spaces (`text:s`), tabs and line breaks are their
 * own tags in OpenDocument, so they're put back.
 */
function readText(source: string): { text: string; parts: number } {
  const blocks: string[] = []
  const paragraphs: Paragraph[] = []
  /** Tables being read, innermost last: rows of cells. */
  const tables: string[][][] = []
  let lists = 0
  let skipped = 0
  /** A finished paragraph or table: into the cell being read, else after the paragraph it's in, else a block. */
  const emit = (text: string): void => {
    if (!text) return
    const row = tables.at(-1)?.at(-1)
    const at = (row?.length ?? 0) - 1
    if (row && at >= 0) row[at] = row[at] ? `${row[at]}\n${text}` : text
    else if (paragraphs.length > 0) paragraphs.at(-1)!.after.push(text)
    else blocks.push(text)
  }
  walk(source, {
    open: ({ name, attributes }) => {
      if (SKIPPED.has(name)) skipped++
      if (skipped) return
      const paragraph = paragraphs.at(-1)
      if (name === 'p' || name === 'h') {
        paragraphs.push({
          text: '',
          level: name === 'h' ? Number(attributes['outline-level'] ?? 1) || 1 : 0,
          list: lists,
          after: [],
        })
      } else if (name === 'list-item') lists++
      else if (name === 's' && paragraph) paragraph.text += ' '.repeat(Math.min(Number(attributes.c ?? 1) || 1, 100))
      else if (name === 'tab' && paragraph) paragraph.text += '\t'
      else if (name === 'line-break' && paragraph) paragraph.text += '\n'
      else if (name === 'table') tables.push([])
      else if (name === 'table-row') tables.at(-1)?.push([])
      else if (name === 'table-cell' || name === 'covered-table-cell') {
        const repeat = Math.min(Number(attributes['number-columns-repeated'] ?? 1) || 1, 50)
        for (let i = 0; i < repeat; i++) tables.at(-1)?.at(-1)?.push('')
      }
    },
    close: (name) => {
      if (SKIPPED.has(name)) {
        skipped--
        return
      }
      if (skipped) return
      if (name === 'p' || name === 'h') {
        const paragraph = paragraphs.pop()!
        const text = paragraph.text.trim()
        const marked = !text
          ? ''
          : paragraph.level
            ? `${'#'.repeat(Math.min(paragraph.level, 6))} ${text}`
            : paragraph.list
              ? `${'  '.repeat(paragraph.list - 1)}- ${text}`
              : text
        // A nested paragraph (in a text box) goes after the one it sits in, as Word's do.
        if (paragraphs.length > 0) paragraphs.at(-1)!.after.push(...[marked, ...paragraph.after].filter(Boolean))
        else {
          emit(marked)
          for (const after of paragraph.after) emit(after)
        }
      } else if (name === 'list-item') lists--
      else if (name === 'table') {
        const rows = tables.pop()!.filter((row) => row.some(Boolean))
        const width = Math.max(0, ...rows.map((row) => row.findLastIndex(Boolean) + 1))
        emit(markdownTable(rows.map((row) => row.slice(0, width))).replace(/\n/g, tables.length > 0 ? ' ' : '\n'))
      }
    },
    text: (text) => {
      if (skipped) return
      const paragraph = paragraphs.at(-1)
      if (paragraph) paragraph.text += text.replace(/\s+/g, ' ')
    },
  })
  return { text: blocks.join('\n\n'), parts: 0 }
}

/** Each sheet as CSV under `## Sheet: name`, as Excel's are: numbers, dates and times as their values. */
function readSheets(source: string): { text: string; parts: number } {
  const sheets: { name: string; rows: string[][] }[] = []
  let rows: string[][] | null = null
  let row: string[] | null = null
  let rowRepeat = 1
  /** Blank rows waiting for one with something in it, so trailing ones are never added. */
  let blank = 0
  let cell: { value: string | null; repeat: number; lines: string[] } | null = null
  let line: string | null = null
  let nested = 0
  walk(source, {
    open: ({ name, attributes }) => {
      if (name === 'table') {
        // A table inside a cell is rare; its text joins the cell's.
        if (rows) {
          nested++
          return
        }
        rows = []
        blank = 0
        sheets.push({ name: attributes.name ?? 'Sheet', rows })
      } else if (nested) return
      else if (name === 'table-row' && rows) {
        row = []
        rowRepeat = Number(attributes['number-rows-repeated'] ?? 1) || 1
      } else if ((name === 'table-cell' || name === 'covered-table-cell') && row) {
        cell = {
          value: cellValue(attributes),
          repeat: Number(attributes['number-columns-repeated'] ?? 1) || 1,
          lines: [],
        }
      } else if (name === 'p' && cell) line = ''
      else if (name === 's' && line !== null) line += ' '.repeat(Math.min(Number(attributes.c ?? 1) || 1, 100))
      else if (name === 'tab' && line !== null) line += '\t'
      else if (name === 'line-break' && line !== null) line += '\n'
    },
    close: (name) => {
      if (name === 'table' && nested) {
        nested--
        return
      }
      if (nested) return
      if (name === 'p' && cell && line !== null) {
        cell.lines.push(line)
        line = null
      } else if ((name === 'table-cell' || name === 'covered-table-cell') && cell && row) {
        const value = cell.value ?? cell.lines.join('\n')
        // Blank cells repeated to the end of the row are filler, trimmed with the row.
        for (let i = 0; i < Math.min(cell.repeat, MAX_REPEAT); i++) row.push(value)
        cell = null
      } else if (name === 'table-row' && row && rows) {
        while (row.length > 0 && row.at(-1) === '') row.pop()
        if (row.length === 0) blank += rowRepeat
        else {
          for (let i = 0; i < Math.min(blank, MAX_REPEAT * 10); i++) rows.push([])
          blank = 0
          for (let i = 0; i < Math.min(rowRepeat, MAX_REPEAT); i++) rows.push(row)
        }
        row = null
      } else if (name === 'table') rows = null
    },
    text: (text) => {
      if (line !== null) line += text
    },
  })
  const out = sheets.map((s) => `## Sheet: ${s.name}\n${s.rows.map((r) => r.map(csvCell).join(',')).join('\n')}`.trim())
  return { text: out.join('\n\n'), parts: sheets.length }
}

/**
 * A cell's value from its attributes, for numbers, dates, times and true or false, so they read
 * as values rather than as they're shown (`£1,499.50` is `1499.5`), as Excel's do. Null for text.
 */
function cellValue(attributes: Record<string, string>): string | null {
  switch (attributes['value-type']) {
    case 'float':
    case 'percentage':
    case 'currency':
      return attributes.value ?? null
    case 'boolean':
      return attributes['boolean-value'] === 'true' ? 'TRUE' : 'FALSE'
    case 'date': {
      // `2024-03-01`, or `2024-03-01T14:30:00`, which reads as `2024-03-01 14:30`.
      const [day, time] = (attributes['date-value'] ?? '').split('T')
      if (!time) return day ?? null
      const clock = time.replace(/\.\d+$/, '')
      return `${day} ${clock.endsWith(':00') ? clock.slice(0, 5) : clock}`
    }
    case 'time': {
      // `PT14H30M00S` is `14:30`.
      const match = /PT(\d+)H(\d+)M(\d+)/.exec(attributes['time-value'] ?? '')
      if (!match) return null
      const [, h, m, sec] = match
      return `${h!.padStart(2, '0')}:${m!.padStart(2, '0')}${Number(sec) ? `:${sec!.padStart(2, '0')}` : ''}`
    }
    default:
      return null
  }
}

/** Each slide's text in order under `## Slide N`, then its speaker notes, as PowerPoint's are. */
function readSlides(source: string): { text: string; parts: number } {
  const slides: { lines: string[]; notes: string[] }[] = []
  let line: string | null = null
  let inNotes = false
  walk(source, {
    open: ({ name, attributes }) => {
      if (name === 'page' && !inNotes) slides.push({ lines: [], notes: [] })
      else if (name === 'notes') inNotes = true
      else if (name === 'p' && slides.length > 0) line = ''
      else if (name === 's' && line !== null) line += ' '.repeat(Math.min(Number(attributes.c ?? 1) || 1, 100))
      else if (name === 'line-break' && line !== null) line += '\n'
    },
    close: (name) => {
      if (name === 'notes') inNotes = false
      else if (name === 'p' && line !== null) {
        const slide = slides.at(-1)!
        if (line.trim()) (inNotes ? slide.notes : slide.lines).push(line.trim())
        line = null
      }
    },
    text: (text) => {
      if (line !== null) line += text
    },
  })
  const out = slides.map((slide, i) =>
    [`## Slide ${i + 1}`, ...slide.lines, slide.notes.length ? `Notes: ${slide.notes.join('\n')}` : '']
      .filter(Boolean)
      .join('\n'),
  )
  return { text: out.join('\n\n'), parts: slides.length }
}
