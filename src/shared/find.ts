import type { Nodes } from 'mdast'
import { parseMarkdown } from './maths'
import { previewFirst, previewKind } from './html-preview'
import { isMermaid } from './mermaid'
import { messageText } from './message-parts'
import type { Message } from './types'

/** A piece of text on the page, and which block (paragraph, list item, code block) it's in. */
export interface TextPiece {
  text: string
  block: number
}

/** Where a match starts and ends, as [piece index, offset in that piece]. The end is exclusive. */
export interface TextMatch {
  start: [number, number]
  end: [number, number]
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Finds `query` in the pieces, ignoring case, in order. A match can run across pieces in the same
 * block ("foo **bar**" is three pieces), but not from one block into the next.
 */
export function findMatches(pieces: TextPiece[], query: string): TextMatch[] {
  if (!query) return []
  const pattern = new RegExp(escapeRegExp(query), 'giu')
  const matches: TextMatch[] = []
  let first = 0
  while (first < pieces.length) {
    // One block's run of pieces, and where each starts in their joined text.
    let last = first
    while (last + 1 < pieces.length && pieces[last + 1]!.block === pieces[first]!.block) last++
    const starts: number[] = []
    let text = ''
    for (let i = first; i <= last; i++) {
      starts.push(text.length)
      text += pieces[i]!.text
    }
    /** The piece and offset for a position in the joined text; `end` keeps it in the piece before. */
    const locate = (position: number, end: boolean): [number, number] => {
      let i = starts.length - 1
      while (i > 0 && (end ? starts[i]! >= position : starts[i]! > position)) i--
      return [first + i, position - starts[i]!]
    }
    for (const match of text.matchAll(pattern)) {
      matches.push({ start: locate(match.index, false), end: locate(match.index + match[0].length, true) })
    }
    first = last + 1
  }
  return matches
}

/**
 * The text a message shows, in pieces with their blocks, the way FindBar reads it off the page:
 * your message as you wrote it, and a reply's Markdown as the text it renders to. The message
 * list only puts the messages near the screen on the page, so ⌘F counts matches in these instead,
 * and highlights them on the page once their message is there. Summaries aren't searched.
 */
export function messagePieces(message: Pick<Message, 'role' | 'parts'>): TextPiece[] {
  // Your messages are rendered as Markdown too, keeping their line breaks.
  if (message.role === 'user') return markdownPieces(messageText(message))
  if (message.role !== 'assistant') return []
  const pieces: TextPiece[] = []
  for (const part of message.parts) {
    if (part.type !== 'text' || !part.text) continue
    const offset = pieces.length ? pieces.at(-1)!.block + 1 : 0
    pieces.push(...markdownPieces(part.text).map((p) => ({ ...p, block: p.block + offset })))
  }
  return pieces
}

/**
 * Markdown as the text react-markdown renders it to. A paragraph, heading, table cell or code
 * block is a block, as `p`, `h1`, `td` and `pre` are on the page. Images show no text, and raw
 * HTML shows as it's written.
 */
export function markdownPieces(markdown: string): TextPiece[] {
  const pieces: TextPiece[] = []
  let blocks = 0
  const walk = (node: Nodes, block: number | null): void => {
    switch (node.type) {
      case 'text':
      case 'inlineCode':
      case 'html':
        // HTML between blocks stands on its own, like the text it becomes.
        pieces.push({ text: node.value, block: block ?? blocks++ })
        return
      case 'code':
        // A ```math block is drawn as maths, like $$…$$, a ```mermaid one as a diagram, and an SVG
        // or a whole HTML page starts as its preview.
        if (node.lang !== 'math' && !isMermaid(node.lang ?? undefined) && !startsAsPreview(node.lang, node.value))
          pieces.push({ text: node.value, block: blocks++ })
        return
      // Maths is drawn by KaTeX, not as text, so it isn't searched.
      case 'math':
      case 'inlineMath':
        return
      case 'break':
        // A <br> and the line break after it.
        if (block !== null) pieces.push({ text: '\n', block })
        return
      case 'paragraph':
      case 'heading':
      case 'tableCell': {
        const own = blocks++
        for (const child of node.children) walk(child, own)
        return
      }
      case 'image':
      case 'imageReference':
      case 'definition':
        return
      default:
        if ('children' in node) for (const child of node.children) walk(child, block)
    }
  }
  walk(parseMarkdown(markdown), null)
  return pieces
}

/** Whether a code block starts as a preview (shared/html-preview.ts), not code. */
function startsAsPreview(language: string | null | undefined, code: string): boolean {
  const kind = previewKind(language ?? undefined, code)
  return kind !== null && previewFirst(kind, code)
}
