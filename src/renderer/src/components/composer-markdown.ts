import { type Range } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { markdownLanguage } from '@codemirror/lang-markdown'

/**
 * Markdown as you type it in the composer (Liam, 28 Dec: "``` doesn't work, and neither does
 * `some text`"): code in monospace, a block of it tinted, inline code in a pill, bold in bold,
 * headings larger, and the marks that make them (` ``` `, `**`, `#`, `-`) faded rather than
 * hidden, so what you see is still what you typed and what's sent. Parsed as GitHub Markdown, the
 * way your message will render once sent.
 */

/** Marks drawn faint: the Markdown that makes the style, not the text. */
const MARKS = new Set([
  'CodeMark',
  'CodeInfo',
  'EmphasisMark',
  'StrikethroughMark',
  'HeaderMark',
  'QuoteMark',
  'LinkMark',
  'URL',
  'HorizontalRule',
])

/** A style for the text between the marks, by the node it's in. */
const STYLES: Record<string, string> = {
  StrongEmphasis: 'cm-md-strong',
  Emphasis: 'cm-md-em',
  Strikethrough: 'cm-md-strike',
  InlineCode: 'cm-md-inline-code',
  Link: 'cm-md-link',
  ListMark: 'cm-md-list-mark',
  TaskMarker: 'cm-md-list-mark',
  ATXHeading1: 'cm-md-h1',
  ATXHeading2: 'cm-md-h2',
  ATXHeading3: 'cm-md-h3',
  ATXHeading4: 'cm-md-h4',
  ATXHeading5: 'cm-md-h4',
  ATXHeading6: 'cm-md-h4',
}

// Code is code: no spelling squiggles or autocorrect in it.
const NOT_WORDS = { spellcheck: 'false', autocorrect: 'off' }
const mark = (className: string) =>
  Decoration.mark({ class: className, ...(className === 'cm-md-inline-code' ? { attributes: NOT_WORDS } : {}) })
const line = (className: string) =>
  Decoration.line({ class: className, ...(className.startsWith('cm-md-code') ? { attributes: NOT_WORDS } : {}) })
const FAINT = mark('cm-md-mark')

function decorate(view: EditorView): DecorationSet {
  const ranges: Range<Decoration>[] = []
  const { doc } = view.state
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter(node) {
        if (MARKS.has(node.name)) {
          if (node.to > node.from) ranges.push(FAINT.range(node.from, node.to))
          return
        }
        const style = STYLES[node.name]
        if (style && node.to > node.from) ranges.push(mark(style).range(node.from, node.to))
        // A code block's lines, tinted as one block: rounded at its first and last line.
        if (node.name === 'FencedCode' || node.name === 'CodeBlock' || node.name === 'Blockquote') {
          const block = node.name === 'Blockquote' ? 'cm-md-quote' : 'cm-md-code'
          const first = doc.lineAt(node.from).number
          const last = doc.lineAt(node.to).number
          for (let n = first; n <= last; n++) {
            const edges = `${n === first ? ` ${block}-first` : ''}${n === last ? ` ${block}-last` : ''}`
            ranges.push(line(`${block}${edges}`).range(doc.line(n).from))
          }
        }
      },
    })
  }
  return Decoration.set(ranges, true)
}

const styling = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = decorate(view)
    }
    update(update: ViewUpdate): void {
      if (update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state))
        this.decorations = decorate(update.view)
    }
  },
  { decorations: (plugin) => plugin.decorations },
)

const MONO = { fontFamily: 'var(--font-mono)', fontSize: '0.88em' }

const look = EditorView.theme({
  '.cm-md-mark': { color: 'var(--muted-foreground)', opacity: '0.7' },
  '.cm-md-strong': { fontWeight: '600' },
  '.cm-md-em': { fontStyle: 'italic' },
  '.cm-md-strike': { textDecoration: 'line-through' },
  '.cm-md-link': { color: 'var(--mention)' },
  '.cm-md-list-mark': { color: 'var(--muted-foreground)' },
  '.cm-md-h1': { fontWeight: '650', fontSize: '1.3em' },
  '.cm-md-h2': { fontWeight: '650', fontSize: '1.15em' },
  '.cm-md-h3': { fontWeight: '650', fontSize: '1.05em' },
  '.cm-md-h4': { fontWeight: '650' },
  '.cm-md-inline-code': {
    ...MONO,
    background: 'var(--code-bg)',
    borderRadius: '4px',
    padding: '0.1em 0.25em',
    boxDecorationBreak: 'clone',
  },
  // The block's lines, inset like a reply's code block, with its corners on its first and last.
  '.cm-line.cm-md-code': {
    ...MONO,
    background: 'var(--code-bg)',
    padding: '0 10px',
    tabSize: '4',
  },
  '.cm-line.cm-md-code-first': { borderTopLeftRadius: '8px', borderTopRightRadius: '8px', paddingTop: '4px' },
  '.cm-line.cm-md-code-last': {
    borderBottomLeftRadius: '8px',
    borderBottomRightRadius: '8px',
    paddingBottom: '4px',
  },
  '.cm-line.cm-md-quote': {
    borderLeft: '3px solid var(--border)',
    paddingLeft: '10px',
    color: 'var(--muted-foreground)',
  },
})

/** Live Markdown for the composer's editor (ComposerEditor.tsx). */
export function composerMarkdown() {
  // The language alone, not `markdown()`: that brings HTML, CSS and JavaScript for code in HTML
  // blocks (233 KB), and ↩ and ⌫ for lists, where the composer has its own (composer-code.ts).
  return [markdownLanguage, styling, look]
}
