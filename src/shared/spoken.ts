import type { Nodes } from 'mdast'
import { parseMarkdown } from './maths'

/**
 * A reply as it's read aloud (10.4): what a person would say. Links read as their words, not
 * their address; a code block, a table and a formula are each named in a few words rather than
 * read out symbol by symbol; Markdown's own marks aren't read at all. One paragraph or list item a
 * line, which the voice reads one at a time.
 */
export function spokenText(markdown: string): string[] {
  return parseMarkdown(markdown)
    .children.flatMap(lines)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

function lines(node: Nodes): string[] {
  switch (node.type) {
    case 'paragraph':
    case 'heading':
      return [words(node)]
    case 'blockquote':
      return node.children.flatMap(lines)
    case 'list':
      return node.children.flatMap((item) => item.children.flatMap(lines))
    case 'code':
      return ['There’s some code here, left out.']
    case 'table':
      return ['There’s a table here, left out.']
    case 'math':
      return ['There’s a formula here, left out.']
    default:
      return []
  }
}

/** A paragraph's words: text, emphasis and link text, without the marks or addresses. */
function words(node: Nodes): string {
  if (node.type === 'text') return node.value
  if (node.type === 'inlineCode') return node.value
  if (node.type === 'inlineMath') return 'a formula'
  if (node.type === 'break') return ' '
  if (node.type === 'image') return node.alt ?? ''
  return 'children' in node ? (node.children as Nodes[]).map(words).join('') : ''
}
