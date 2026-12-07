import type { List, ListItem, Nodes, Parent, Table } from 'mdast'
import { isDisplay, parseMarkdown } from './maths'

/**
 * A reply's Markdown as plain text, for pasting into apps that don't read Markdown (Mail, Notes,
 * a text field), where `**` and `#` would show as they are. Paragraphs keep their blank lines,
 * list items keep a bullet or number, links keep their address after the text, code keeps its
 * text without the fences, maths its LaTeX, and table cells are separated by tabs so a spreadsheet
 * splits them.
 */
export function markdownToPlainText(markdown: string): string {
  return blocks(parseMarkdown(markdown).children).trimEnd()
}

const blocks = (nodes: Nodes[]): string =>
  nodes
    .map(block)
    .filter((text) => text !== '')
    .join('\n\n')

function block(node: Nodes): string {
  switch (node.type) {
    case 'paragraph':
    case 'heading':
      return inline(node.children)
    case 'blockquote':
      return blocks(node.children)
    case 'list':
      return list(node)
    case 'code':
    case 'html':
      return node.value
    // Maths has no text form but its LaTeX.
    case 'math':
      return `$$\n${node.value}\n$$`
    case 'table':
      return table(node)
    // A rule, a link definition or a footnote's text says nothing once the Markdown is gone.
    default:
      return ''
  }
}

function list(node: List): string {
  const start = node.start ?? 1
  return node.children
    .map((item, i) => {
      const marker = item.checked == null ? (node.ordered ? `${start + i}.` : '•') : item.checked ? '☑' : '☐'
      return listItem(item, marker)
    })
    .join(node.spread ? '\n\n' : '\n')
}

/** The item's text after its marker, with later lines indented to line up under the first. */
function listItem(item: ListItem, marker: string): string {
  const indent = ' '.repeat(marker.length + 1)
  const text = item.children
    .map(block)
    .filter((t) => t !== '')
    .join(item.spread ? '\n\n' : '\n')
  const lines = text.split('\n').map((line, i) => (i === 0 || line === '' ? line : indent + line))
  return `${marker} ${lines.join('\n')}`
}

const table = (node: Table): string => tableAsTsv(tableCells(node))

/** Each row's cells as plain text. */
export const tableCells = (node: Table): string[][] =>
  node.children.map((row) => row.children.map((cell) => inline(cell.children)))

/**
 * Rows as tab-separated text, which Numbers, Excel and Sheets split into cells when it's pasted.
 * A tab or line break inside a cell would split it too, so those become spaces.
 */
export const tableAsTsv = (rows: string[][]): string =>
  rows.map((row) => row.map((cell) => cell.replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n')

const inline = (nodes: Nodes[]): string => nodes.map(span).join('')

function span(node: Nodes): string {
  switch (node.type) {
    case 'text':
    case 'inlineCode':
    case 'html':
      return node.value
    case 'break':
      return '\n'
    case 'inlineMath':
      return isDisplay(node) ? `$$${node.value}$$` : `$${node.value}$`
    case 'image':
    case 'imageReference':
      return node.alt ?? ''
    case 'link': {
      const text = inline(node.children)
      // An address written out (https://example.com, or an email) already says where it goes.
      const bare = node.url.replace(/^mailto:/, '')
      return text === node.url || text === bare || !node.url ? text : `${text} (${node.url})`
    }
    case 'footnoteReference':
      return `[${node.label ?? node.identifier}]`
    default:
      return 'children' in node ? inline((node as Parent).children as Nodes[]) : ''
  }
}
