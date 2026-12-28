import { type Range } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { markdownLanguage } from '@codemirror/lang-markdown'
import { mentionSpans, mentionsChanged } from './composer-mentions'

/**
 * Markdown as you type it in the composer (Liam, 28 Dec: "``` doesn't work, and neither does
 * `some text`"): code in monospace, a block of it tinted, inline code in a pill, bold in bold,
 * headings larger, a list's `-` a bullet. The marks that make them (` ``` `, `**`, `#`, a link's
 * URL) are hidden until the cursor is in what they mark (on its line, for a fence, heading or
 * quote), then show faded, so you can edit them, as Obsidian does (Liam, 28 Dec: "why do I still
 * see the ```?"). The text itself is unchanged: it's what's sent. Parsed as GitHub Markdown, the
 * way your message will render once sent. An `@` mention's name is left as written.
 */

/** The Markdown that makes the style, not the text: hidden, or faint while you edit it. */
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
  // A line underlined with `===` or `---`.
  SetextHeading1: 'cm-md-h1',
  SetextHeading2: 'cm-md-h2',
}

// Code is code: no spelling squiggles or autocorrect in it.
const NOT_WORDS = { spellcheck: 'false', autocorrect: 'off' }
const mark = (className: string) =>
  Decoration.mark({ class: className, ...(className === 'cm-md-inline-code' ? { attributes: NOT_WORDS } : {}) })
const line = (className: string) =>
  Decoration.line({ class: className, ...(className.startsWith('cm-md-code') ? { attributes: NOT_WORDS } : {}) })
const FAINT = mark('cm-md-mark')

/** A list's `-`, `*` or `+` drawn as a bullet, as Slack does (Liam, 28 Dec: "just seamless"). */
class Bullet extends WidgetType {
  eq(): boolean {
    return true
  }
  toDOM(): HTMLElement {
    const span = document.createElement('span')
    span.className = 'cm-md-bullet'
    span.textContent = '•'
    return span
  }
}
const BULLET = Decoration.replace({ widget: new Bullet() })
const HIDDEN = Decoration.replace({})
/** Marks that belong to their line (a fence, a heading's `#`, a quote's `>`), not to a span. */
const LINE_MARKS = new Set(['HeaderMark', 'QuoteMark', 'HorizontalRule'])

function decorate(view: EditorView): DecorationSet {
  const ranges: Range<Decoration>[] = []
  const { doc } = view.state
  // Only where you're typing: an unfocused composer shows none of its marks.
  const caret = view.hasFocus ? view.state.selection.main : null
  const onLine = (at: number) =>
    !!caret &&
    doc.lineAt(caret.from).number <= doc.lineAt(at).number &&
    doc.lineAt(at).number <= doc.lineAt(caret.to).number
  const within = (from: number, to: number) => !!caret && caret.from <= to && caret.to >= from
  const mentions = mentionSpans(view.state)
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter(node) {
        if (mentions.some((m) => m.from <= node.from && node.to <= m.to)) return false
        // A fence you're still typing, with no line after it yet, is just text: the block starts
        // when ↩ or ⇧↩ gives it a line (Liam, 28 Dec: "why do I still see ``` the first time?").
        if (node.name === 'FencedCode' && doc.lineAt(node.from).number === doc.lineAt(node.to).number) return false
        // A web address on its own (`https://…`, `<https://…>`) is a link, not a mark.
        if (node.name === 'URL' && node.node.parent?.name !== 'Link' && node.node.parent?.name !== 'Image') {
          ranges.push(mark('cm-md-link').range(node.from, node.to))
          return
        }
        if (MARKS.has(node.name)) {
          if (node.to <= node.from) return
          const parent = node.node.parent
          const inFence = parent?.name === 'FencedCode'
          const shown =
            inFence || LINE_MARKS.has(node.name)
              ? onLine(node.from)
              : within(parent?.from ?? node.from, parent?.to ?? node.to)
          // A fence's language stays, as the block's label.
          if (shown || node.name === 'CodeInfo') ranges.push(FAINT.range(node.from, node.to))
          else {
            // A heading's or quote's space after its mark goes with it.
            const space = LINE_MARKS.has(node.name) && doc.sliceString(node.to, node.to + 1) === ' ' ? 1 : 0
            ranges.push(HIDDEN.range(node.from, node.to + space))
            // A rule (`---`) is drawn as one; a heading's underline is a thin line, not blank.
            const lineFrom = doc.lineAt(node.from).from
            if (node.name === 'HorizontalRule') ranges.push(line('cm-md-hr').range(lineFrom))
            else if (parent?.name.startsWith('SetextHeading') && node.name === 'HeaderMark')
              ranges.push(line('cm-md-thin').range(lineFrom))
          }
          return
        }
        if (node.name === 'ListMark' && /^[-*+]$/.test(doc.sliceString(node.from, node.to))) {
          ranges.push(BULLET.range(node.from, node.to))
          return
        }
        const style = STYLES[node.name]
        if (style && node.to > node.from) ranges.push(mark(style).range(node.from, node.to))
        // A code block's lines, tinted as one block: rounded at its first and last line.
        if (node.name === 'FencedCode' || node.name === 'CodeBlock' || node.name === 'Blockquote') {
          const block = node.name === 'Blockquote' ? 'cm-md-quote' : 'cm-md-code'
          const first = doc.lineAt(node.from).number
          const last = doc.lineAt(node.to).number
          const fenced = node.name === 'FencedCode'
          const closed = fenced && /^\s*(`{3,}|~{3,})\s*$/.test(doc.line(last).text) && last > first
          for (let n = first; n <= last; n++) {
            const edges = `${n === first ? ` ${block}-first` : ''}${n === last ? ` ${block}-last` : ''}`
            // A fence's line, its marks hidden, is a thin edge of the block.
            const fence = fenced && (n === first || (n === last && closed)) && !onLine(doc.line(n).from)
            // With no language to show, a hidden fence is only the block's padding.
            const bare = fence && /^\s*(`{3,}|~{3,})\s*$/.test(doc.line(n).text)
            const kind = bare ? ' cm-md-fence-bare' : fence ? ' cm-md-fence' : ''
            ranges.push(line(`${block}${edges}${kind}`).range(doc.line(n).from))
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
      if (
        update.docChanged ||
        update.selectionSet ||
        update.focusChanged ||
        update.viewportChanged ||
        mentionsChanged(update) ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      )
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
  // As wide as the `-` it stands for, more or less, so the text after it doesn't jump.
  '.cm-md-bullet': { color: 'var(--muted-foreground)', display: 'inline-block', minWidth: '0.45em' },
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
  // A fence's line while hidden: its language small, as the block's label; a closing one, a thin
  // edge. A heading's hidden underline is as thin.
  '.cm-line.cm-md-fence, .cm-line.cm-md-thin': { fontSize: '0.72em', lineHeight: '1.6' },
  '.cm-line.cm-md-fence-bare': { fontSize: '0.4em', lineHeight: '1' },
  // A hidden `---`: a rule across the middle of its line, as a reply draws one.
  '.cm-line.cm-md-hr': {
    backgroundImage: 'linear-gradient(var(--border), var(--border))',
    backgroundSize: '100% 1px',
    backgroundPosition: 'center',
    backgroundRepeat: 'no-repeat',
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
