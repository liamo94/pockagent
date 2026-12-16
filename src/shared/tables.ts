import type { Element, ElementContent, Root, RootContent } from 'hast'
import type { Nodes, Table } from 'mdast'
import { parseMarkdown } from './maths'
import { tableAsTsv, tableCells } from './plain-text'

/** A table in a reply, in each of the forms its Copy and Paste menus offer. */
export type TableCopies = {
  /** The table's Markdown as the model wrote it. */
  markdown: string
  /** Tab-separated, for pasting into a spreadsheet. */
  spreadsheet: string
  csv: string
}

/**
 * The table that starts at `offset` in `markdown` (where react-markdown says it starts), or null.
 * Inside a list or a quote, the indent or `>` before each of its lines is left out.
 */
export function tableAt(markdown: string, offset: number): TableCopies | null {
  const tree = parseMarkdown(markdown)
  const table = findTable(tree, offset)
  const { start, end } = table?.position ?? {}
  if (!table || start?.offset == null || end?.offset == null) return null
  const prefix = start.column - 1
  const markdownText = markdown
    .slice(start.offset, end.offset)
    .split('\n')
    .map((line, i) => (i === 0 ? line : line.slice(prefix)))
    .join('\n')
  const rows = tableCells(table)
  return { markdown: markdownText, spreadsheet: tableAsTsv(rows), csv: tableAsCsv(rows) }
}

function findTable(node: Nodes, offset: number): Table | null {
  if (node.type === 'table' && node.position?.start.offset === offset) return node
  if (!('children' in node)) return null
  for (const child of node.children) {
    const found = findTable(child, offset)
    if (found) return found
  }
  return null
}

/** Rows as CSV (RFC 4180): a cell with a comma, a quote or a line break goes in quotes. */
export const tableAsCsv = (rows: string[][]): string =>
  rows
    .map((row) => row.map((cell) => (/[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join(','))
    .join('\n')

/** A column this many characters wide or less never wraps; a wider one wraps but keeps this width. */
export const MIN_COLUMN = 16

/**
 * A rehype plugin that gives each table cell a minimum width (`--min-ch`, in characters) from the
 * longest cell in its column, up to `MIN_COLUMN`. Without it, a table too wide for the window
 * squeezes every column to its longest word before it scrolls: a column of sentences ends up a
 * word wide and very tall, beside a URL that won't break. A header counts only its longest word
 * (12.28): "Output $/M" over a column of prices wraps rather than widening it.
 */
export function rehypeTableColumns() {
  return (tree: Root): void => {
    const visit = (node: Root | RootContent): void => {
      if (node.type !== 'root' && node.type !== 'element') return
      if (node.type === 'element' && node.tagName === 'table') return sizeColumns(node)
      node.children.forEach(visit)
    }
    visit(tree)
  }
}

function sizeColumns(table: Element): void {
  const rows = elements(table).flatMap((part) => (part.tagName === 'tr' ? [part] : elements(part)))
  const cells = rows.map((row) => elements(row).filter((cell) => cell.tagName === 'td' || cell.tagName === 'th'))
  const widths: number[] = []
  for (const row of cells) {
    row.forEach((cell, column) => {
      const text = textOf(cell.children).trim()
      const length = cell.tagName === 'th' ? Math.max(0, ...text.split(/\s+/).map((word) => word.length)) : text.length
      widths[column] = Math.max(widths[column] ?? 0, Math.min(length, MIN_COLUMN))
    })
  }
  for (const row of cells) {
    row.forEach((cell, column) => {
      cell.properties.style = `--min-ch: ${widths[column]}`
    })
  }
}

const elements = (node: Element): Element[] =>
  node.children.filter((child): child is Element => child.type === 'element')

const textOf = (nodes: ElementContent[]): string =>
  nodes
    .map((node) => (node.type === 'text' ? node.value : node.type === 'element' ? textOf(node.children) : ''))
    .join('')
