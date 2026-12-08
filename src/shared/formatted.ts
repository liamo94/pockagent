import type { Definition, List, Nodes, Parent, Root, Table } from 'mdast'
import { isDisplay, parseMarkdown } from './maths'
import { isWebUrl } from './pages'

/**
 * A reply's Markdown as formatted text (HTML), for the clipboard alongside the Markdown itself:
 * Mail, Notes, Pages, Docs and Slack paste the formatting, while editors, terminals and plain text
 * fields take the Markdown. Styles are inline, since the HTML leaves the app without its styles.
 * Code is monospace on a light grey box without syntax colours, which clash with other apps'
 * themes; maths stays as its LaTeX, which most apps can't draw.
 */
export function markdownToHtml(markdown: string): string {
  const tree = parseMarkdown(markdown)
  const definitions = new Map<string, Definition>()
  collectDefinitions(tree, definitions)
  return `<meta charset="utf-8">${blocks(tree.children, { definitions })}`
}

interface Context {
  definitions: Map<string, Definition>
}

const MONO = "ui-monospace, 'SF Mono', Menlo, monospace"
const CODE_BLOCK = `font-family: ${MONO}; font-size: 12px; background: #f4f5f5; padding: 8px 10px; border-radius: 6px; white-space: pre-wrap;`
const CODE_SPAN = `font-family: ${MONO}; font-size: 0.92em; background: #f0f1f1; padding: 1px 4px; border-radius: 4px;`
const CELL = 'border: 1px solid #d0d4d3; padding: 4px 8px;'

const escape = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function collectDefinitions(node: Nodes | Root, into: Map<string, Definition>): void {
  if (node.type === 'definition') into.set(node.identifier, node)
  if ('children' in node) for (const child of node.children) collectDefinitions(child as Nodes, into)
}

const blocks = (nodes: Nodes[], context: Context): string => nodes.map((node) => block(node, context)).join('')

function block(node: Nodes, context: Context): string {
  switch (node.type) {
    case 'paragraph':
      return `<p>${inline(node.children, context)}</p>`
    case 'heading':
      return `<h${node.depth}>${inline(node.children, context)}</h${node.depth}>`
    case 'blockquote':
      return `<blockquote>${blocks(node.children, context)}</blockquote>`
    case 'list':
      return list(node, context)
    case 'code':
      return `<pre style="${CODE_BLOCK}"><code>${escape(node.value)}</code></pre>`
    // Raw HTML in a reply is shown as text, as the app shows it: pasting it as HTML could do anything.
    case 'html':
      return `<p>${escape(node.value)}</p>`
    case 'math':
      return `<p style="font-family: ${MONO};">$$<br>${escape(node.value).replace(/\n/g, '<br>')}<br>$$</p>`
    case 'table':
      return table(node, context)
    case 'thematicBreak':
      return '<hr>'
    case 'footnoteDefinition':
      return `<p>[${escape(node.label ?? node.identifier)}] ${node.children
        .map((child) => (child.type === 'paragraph' ? inline(child.children, context) : block(child, context)))
        .join(' ')}</p>`
    // A link definition says nothing on its own: the links that use it carry its address.
    default:
      return ''
  }
}

function list(node: List, context: Context): string {
  const tag = node.ordered ? 'ol' : 'ul'
  const start = node.ordered && node.start != null && node.start !== 1 ? ` start="${node.start}"` : ''
  const items = node.children.map((item) => {
    const box = item.checked == null ? '' : item.checked ? '☑ ' : '☐ '
    // A tight list's paragraphs are just its items' text.
    const body = item.children
      .map((child) =>
        child.type === 'paragraph' && !item.spread ? inline(child.children, context) : block(child, context),
      )
      .join('')
    return `<li>${box}${body}</li>`
  })
  return `<${tag}${start}>${items.join('')}</${tag}>`
}

function table(node: Table, context: Context): string {
  const rows = node.children.map((row, r) => {
    const cells = row.children.map((cell, c) => {
      const tag = r === 0 ? 'th' : 'td'
      const align = node.align?.[c] ? ` text-align: ${node.align[c]};` : ''
      return `<${tag} style="${CELL}${align}">${inline(cell.children, context)}</${tag}>`
    })
    return `<tr>${cells.join('')}</tr>`
  })
  return `<table style="border-collapse: collapse;">${rows.join('')}</table>`
}

const inline = (nodes: Nodes[], context: Context): string => nodes.map((node) => span(node, context)).join('')

function span(node: Nodes, context: Context): string {
  switch (node.type) {
    case 'text':
      return escape(node.value)
    case 'inlineCode':
      return `<code style="${CODE_SPAN}">${escape(node.value)}</code>`
    case 'html':
      return escape(node.value)
    case 'break':
      return '<br>'
    case 'emphasis':
      return `<em>${inline(node.children, context)}</em>`
    case 'strong':
      return `<strong>${inline(node.children, context)}</strong>`
    case 'delete':
      return `<del>${inline(node.children, context)}</del>`
    case 'inlineMath':
      return escape(isDisplay(node) ? `$$${node.value}$$` : `$${node.value}$`)
    case 'link':
      return link(node.url, inline(node.children, context))
    case 'linkReference': {
      const found = context.definitions.get(node.identifier)
      const text = inline(node.children, context)
      return found ? link(found.url, text) : text
    }
    case 'image':
      return image(node.url, node.alt ?? '')
    case 'imageReference': {
      const found = context.definitions.get(node.identifier)
      return found ? image(found.url, node.alt ?? '') : escape(node.alt ?? '')
    }
    case 'footnoteReference':
      return `<sup>[${escape(node.label ?? node.identifier)}]</sup>`
    default:
      return 'children' in node ? inline((node as Parent).children as Nodes[], context) : ''
  }
}

/** Only web and mail links stay links; any other kind (a script, a file) is just its text. */
const link = (url: string, text: string): string =>
  isWebUrl(url) || url.startsWith('mailto:') ? `<a href="${escape(url)}">${text}</a>` : text

/**
 * An image written into the reply goes with it. One from the web goes as a link with its
 * description: as an image, the app you paste into would fetch it, which the reply never did
 * unless you asked.
 */
function image(url: string, alt: string): string {
  if (/^data:image\//i.test(url)) return `<img src="${escape(url)}" alt="${escape(alt)}">`
  return isWebUrl(url) ? `<a href="${escape(url)}">${escape(alt || url)}</a>` : escape(alt)
}
