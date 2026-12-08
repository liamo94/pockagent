import { markdownToPlainText } from './plain-text'

/**
 * Typing code in the composer. Inside a ```` ``` ```` block, ↩ adds a line rather than sending,
 * ↩ after an opening fence adds the closing one, and Tab and ⇧Tab indent. Each returns the edit to
 * make, which the composer applies as typing, so ⌘Z undoes it; null leaves the key to do what it
 * does elsewhere.
 */

/** Replace `from`–`to` with `insert`, then select `selectStart`–`selectEnd`. */
export interface ComposerEdit {
  from: number
  to: number
  insert: string
  selectStart: number
  selectEnd: number
}

interface CodeBlock {
  /** Where its opening fence's line starts and ends (before its line break). */
  open: number
  openEnd: number
  /** Where its code starts: after the opening line's break, or the text's end. */
  body: number
  /** Where its closing fence's line starts, or null while it's open. */
  close: number | null
  indent: string
  fence: string
}

/** The fenced code blocks in `text`, as CommonMark finds them at the top level. */
function codeBlocks(text: string): CodeBlock[] {
  const found: CodeBlock[] = []
  let current: CodeBlock | null = null
  for (let at = 0; at <= text.length;) {
    const newline = text.indexOf('\n', at)
    const end = newline === -1 ? text.length : newline
    const line = text.slice(at, end)
    if (!current) {
      const open = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(line)
      if (open && !(open[2]![0] === '`' && open[3]!.includes('`'))) {
        current = {
          open: at,
          openEnd: end,
          body: newline === -1 ? end : end + 1,
          close: null,
          indent: open[1]!,
          fence: open[2]!,
        }
        found.push(current)
      }
    } else if (new RegExp(`^ {0,3}${current.fence[0]}{${current.fence.length},}[ \\t]*$`).test(line)) {
      current.close = at
      current = null
    }
    if (newline === -1) break
    at = newline + 1
  }
  return found
}

/** The code block whose code `position` is in (a closing fence's line counts up to its start). */
function blockAt(text: string, position: number): CodeBlock | null {
  return (
    codeBlocks(text).find(
      (block) => position >= block.body && position <= (block.close ?? text.length) && position > block.openEnd,
    ) ?? null
  )
}

const caret = (from: number, to: number, insert: string, at: number): ComposerEdit => ({
  from,
  to,
  insert,
  selectStart: at,
  selectEnd: at,
})

/**
 * What ↩ does with the selection `start`–`end`: at the end of an opening fence with no closing
 * one, add it, with the cursor in between; inside a code block, or at the end of its opening line,
 * add a line. Null to send, as ↩ does elsewhere.
 */
export function enterEdit(text: string, start: number, end: number): ComposerEdit | null {
  const opening = codeBlocks(text).find((block) => start === end && start === block.openEnd)
  if (opening && !text.slice(opening.openEnd).trim() && opening.close === null) {
    const insert = `\n\n${opening.indent}${opening.fence}`
    return caret(start, end, insert, start + 1)
  }
  if (opening) return caret(start, end, '\n', start + 1)
  const block = blockAt(text, start)
  return block && block.open === blockAt(text, end)?.open ? caret(start, end, '\n', start + 1) : null
}

const INDENT = '  '

/**
 * What Tab (or ⇧Tab, `outdent`) does inside a code block: with nothing selected, add two spaces
 * at the cursor, or take up to two off the start of its line; with lines selected, indent or
 * outdent each of them. Null outside a code block, where Tab moves on as it does now.
 */
export function indentEdit(text: string, start: number, end: number, outdent: boolean): ComposerEdit | null {
  const block = blockAt(text, start)
  if (!block || block.open !== blockAt(text, end)?.open) return null
  const lineStart = text.lastIndexOf('\n', start - 1) + 1
  if (start === end && !outdent) return caret(start, end, INDENT, start + INDENT.length)
  // A selection that ends at the start of a line doesn't take that line in.
  const last = end > start && text[end - 1] === '\n' ? end - 1 : end
  const lineEnd = text.indexOf('\n', last) === -1 ? text.length : text.indexOf('\n', last)
  const lines = text.slice(lineStart, lineEnd).split('\n')
  const changed = lines.map((line) => (outdent ? line.replace(/^ {1,2}|^\t/, '') : line.trim() ? INDENT + line : line))
  const insert = changed.join('\n')
  // The cursor or selection moves with its line's text; a selection from the start of a line
  // keeps taking in whole lines.
  const firstShift = changed[0]!.length - lines[0]!.length
  const selectStart = start === lineStart && start !== end ? lineStart : Math.max(lineStart, start + firstShift)
  const selectEnd = start === end ? selectStart : end + (insert.length - (lineEnd - lineStart))
  return { from: lineStart, to: lineEnd, insert, selectStart, selectEnd }
}

/**
 * Whether a draft has Markdown in it, so a preview would look different from the text: what
 * Paste as plain text would make of it differs from what you typed.
 */
export const hasMarkdown = (text: string): boolean =>
  text.trim() !== '' && markdownToPlainText(text).trim() !== text.trim()
