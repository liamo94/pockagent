import { fromMarkdown } from 'mdast-util-from-markdown'
import { beforeUnhug, bracketMathRanges, MARKDOWN_EXTENSIONS, unhugDisplayMath } from './maths'
import { fencedCode } from './streaming-code'

/**
 * A reply's Markdown cut into its top-level blocks (paragraphs, headings, lists, code, tables…),
 * so the UI can render each finished block once and only redo the last one as text streams in.
 * Without this, every few words re-parse and re-render the whole reply, which gets slower the
 * longer it grows.
 *
 * Once a later block has started, an earlier one can't change: Markdown never reopens a block it
 * has closed. The exceptions are link definitions (`[name]: url`) and footnotes, which reach
 * across blocks; `crossesBlocks` finds those, and the UI renders such a reply whole.
 */
export class MarkdownBlocks {
  /** Finished blocks, each with the blank lines after it. */
  private done: string[] = []
  /** `done` joined: the text up to where the last block starts. */
  private doneText = ''

  /**
   * Splits `text`, re-parsing only from the start of the last block found last time, when `text`
   * still begins with everything before it (a streaming reply only grows). Joined, `done` and
   * `last` give `text` back.
   */
  split(text: string): { done: string[]; last: string } {
    if (!text.startsWith(this.doneText)) {
      this.done = []
      this.doneText = ''
    }
    const tail = text.slice(this.doneText.length)
    // An open code block runs to the end, so there's nothing to look for: skip parsing it again.
    if (fencedCode(tail)?.end === null) return { done: this.done, last: tail }
    const starts = blockStarts(tail)
    // A block is only finished once the next one starts on a line that has ended: until then, a
    // lone `#` or `-` could still turn out to be part of the paragraph above it.
    const ended = tail.lastIndexOf('\n')
    let from = 0
    for (let i = 1; i < starts.length && starts[i]! <= ended; i++) {
      const lineStart = tail.lastIndexOf('\n', starts[i]! - 1) + 1
      this.done = [...this.done, tail.slice(from, lineStart)]
      from = lineStart
    }
    this.doneText += tail.slice(0, from)
    return { done: this.done, last: tail.slice(from) }
  }
}

/**
 * Where each top-level block in `markdown` starts. Not inside `\[…\]`: each block's maths is
 * normalised on its own (shared/maths.ts), so it has to stay in one piece. Display maths whose
 * `$$` hugs it is read as the UI renders it, or it would run on to the end and nothing after it
 * would be split.
 */
function blockStarts(markdown: string): number[] {
  const { text, added } = unhugDisplayMath(markdown)
  const tree = fromMarkdown(text, MARKDOWN_EXTENSIONS)
  const maths = bracketMathRanges(text, tree)
  return tree.children
    .map((node) => node.position?.start.offset ?? 0)
    .filter((start) => !maths.some(([from, to]) => start > from && start < to))
    .map((start) => beforeUnhug(start, added))
}

/**
 * Whether `markdown` may have a link definition (`[name]: url`) or a footnote (`[^1]: …`), which
 * change how other blocks render, so it can't be split. It errs towards yes: a false alarm only
 * costs rendering the whole reply, as before.
 */
export const crossesBlocks = (markdown: string): boolean => /\[[^\]\n]*\]:/.test(markdown)
