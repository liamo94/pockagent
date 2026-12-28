/**
 * Typing code and lists in the composer. Inside a ```` ``` ```` block, ↩ adds a line rather than
 * sending, ↩ after an opening fence adds the closing one, and Tab and ⇧Tab indent. In a list, ↩
 * starts the next item and ↩ on an empty one ends the list; Tab and ⇧Tab nest an item and bring
 * it back. Each returns the edit to make, which the composer applies as typing, so ⌘Z undoes it;
 * null leaves the key to do what it does elsewhere.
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
  if (!block) return listEnter(text, start, end)
  if (block.open !== blockAt(text, end)?.open) return null
  return leaveBlock(text, start, end, block) ?? caret(start, end, '\n', start + 1)
}

/**
 * ↩ on an empty last line of a code block leaves it (Liam, 28 Dec: "I can't do a new line
 * without the code block"), as in Slack and Notion: the empty line goes, and the cursor starts a
 * line after the closing fence, which is added if the block has none. A blank line between lines
 * of code stays one.
 */
function leaveBlock(text: string, start: number, end: number, block: CodeBlock): ComposerEdit | null {
  const lineStart = text.lastIndexOf('\n', start - 1) + 1
  const newline = text.indexOf('\n', start)
  const lineEnd = newline === -1 ? text.length : newline
  if (start !== end || lineStart < block.body || text.slice(lineStart, lineEnd).trim()) return null
  if (block.close === null) {
    if (lineEnd !== text.length) return null
    const insert = `${block.indent}${block.fence}\n`
    return caret(lineStart, lineEnd, insert, lineStart + insert.length)
  }
  if (lineEnd + 1 !== block.close) return null
  const closeEnd = text.indexOf('\n', block.close) === -1 ? text.length : text.indexOf('\n', block.close)
  const insert = `${text.slice(block.close, closeEnd)}\n`
  return caret(lineStart, closeEnd, insert, lineStart + insert.length)
}

/**
 * What ⌫ does at the start of a code block's first line, where the opening fence above is hidden
 * (composer-markdown.ts), so ⌫ would join the code onto a line you can't see and break the block.
 * An empty block goes, fences and all; otherwise the cursor goes up to the end of the fence, which
 * shows it, so a second ⌫ edits what you can see. Null anywhere else, to delete as usual.
 */
export function backspaceEdit(text: string, start: number, end: number): ComposerEdit | null {
  if (start !== end) return null
  const block = codeBlocks(text).find((b) => b.body === start && b.body > b.openEnd)
  if (!block) return null
  if (text.slice(block.body, block.close ?? text.length).trim()) return caret(start, end, '', block.openEnd)
  const closeEnd =
    block.close === null
      ? text.length
      : text.indexOf('\n', block.close) === -1
        ? text.length
        : text.indexOf('\n', block.close)
  const to = text[closeEnd] === '\n' ? closeEnd + 1 : closeEnd
  return caret(block.open, to, '', block.open)
}

/**
 * What ↑ or ↓ does at a code block's edge, where its fences are hidden (composer-markdown.ts), so
 * the cursor never stops on a line you can't see (Liam, 28 Dec: "how do I get out of it?
 * Shouldn't arrow down take you to the next line with no code box?"). ↓ on the block's last line
 * leaves it, onto the line after (one is added if there's none, and the closing fence if the block
 * is still open); ↑ on its first line goes to the line above (added if there's none). Into a block
 * from the line just above or below it, the cursor goes straight to its code. Null elsewhere, for
 * the editor's own move. The composer asks only when the key would leave the cursor's line.
 */
export function arrowEdit(text: string, start: number, end: number, down: boolean): ComposerEdit | null {
  if (start !== end) return null
  const lineStart = text.lastIndexOf('\n', start - 1) + 1
  const newline = text.indexOf('\n', start)
  const lineEnd = newline === -1 ? text.length : newline
  const blocks = codeBlocks(text)
  const inside = blocks.find((b) => b.body > b.openEnd && lineStart >= b.body && lineStart < (b.close ?? Infinity))
  if (inside && down) {
    if (inside.close === null) {
      if (lineEnd !== text.length) return null
      const insert = `\n${inside.indent}${inside.fence}\n`
      return caret(lineEnd, lineEnd, insert, lineEnd + insert.length)
    }
    if (lineEnd + 1 !== inside.close) return null
    const closeEnd = text.indexOf('\n', inside.close) === -1 ? text.length : text.indexOf('\n', inside.close)
    if (closeEnd === text.length) return caret(closeEnd, closeEnd, '\n', closeEnd + 1)
    // Another block straight after: into its code, past its hidden fence.
    const next = startsAt(blocks, closeEnd + 1)
    return caret(start, start, '', next ? codeStart(text, next) : closeEnd + 1)
  }
  if (inside) {
    if (lineStart !== inside.body) return null
    if (inside.open === 0) return caret(0, 0, '\n', 0)
    const before = endsAt(text, blocks, inside.open)
    return caret(start, start, '', before ? before.close! - 1 : inside.open - 1)
  }
  if (down) {
    const below = startsAt(blocks, lineEnd + 1)
    return below ? caret(start, start, '', codeStart(text, below)) : null
  }
  const above = endsAt(text, blocks, lineStart)
  return above ? caret(start, start, '', above.close! - 1) : null
}

/** The block with code whose opening fence is the line starting at `lineStart`. */
function startsAt(blocks: CodeBlock[], lineStart: number): CodeBlock | undefined {
  return blocks.find((b) => b.open === lineStart && b.body > b.openEnd && b.body !== b.close)
}

/** The block with code whose closing fence is the line just before the one at `lineStart`. */
function endsAt(text: string, blocks: CodeBlock[], lineStart: number): CodeBlock | undefined {
  return blocks.find(
    (b) =>
      b.close !== null &&
      b.close > b.body &&
      text.indexOf('\n', b.close) !== -1 &&
      text.indexOf('\n', b.close) + 1 === lineStart,
  )
}

/** Where a block's first line of code starts, past the indent of a block in a list item. */
function codeStart(text: string, block: CodeBlock): number {
  let at = block.body
  while (at < block.body + block.indent.length && (text[at] === ' ' || text[at] === '\t')) at++
  return at
}

interface ListItem {
  /** Where its line starts and ends. */
  from: number
  to: number
  indent: string
  /** `-`, `*`, `+`, or a number with `.` or `)`. */
  marker: string
  /** How far its text sits in from its marker: the marker and the spaces after it. */
  width: number
  /** Where what you wrote starts, after the marker, its space and any task box. */
  content: number
  task: boolean
}

/** The list item on the line `position` is on, or null for a line that isn't one. */
function itemAt(text: string, position: number): ListItem | null {
  const from = text.lastIndexOf('\n', position - 1) + 1
  const newline = text.indexOf('\n', position)
  const to = newline === -1 ? text.length : newline
  const found = /^( *)([-*+]|\d{1,9}[.)])( +)(\[[ xX]\] +)?/.exec(text.slice(from, to))
  if (!found) return null
  return {
    from,
    to,
    indent: found[1]!,
    marker: found[2]!,
    width: found[2]!.length + found[3]!.length,
    content: from + found[0].length,
    task: !!found[4],
  }
}

/**
 * The nearest list item above the line starting at `lineStart` that `wanted` picks, looking up
 * through the list: past blank lines and indented lines (an item's continuation), stopping at a
 * line of plain text, where the list began.
 */
function itemAbove(text: string, lineStart: number, wanted: (item: ListItem) => boolean): ListItem | null {
  for (let end = lineStart - 1; end > 0;) {
    const start = text.lastIndexOf('\n', end - 1) + 1
    const line = text.slice(start, end)
    const item = itemAt(text, start)
    if (item && wanted(item)) return item
    if (!item && line.trim() && !line.startsWith(' ')) return null
    end = start - 1
  }
  return null
}

/** The marker the item after `item` gets: the next number, or the same bullet. */
function nextMarker(marker: string): string {
  const numbered = /^(\d+)([.)])$/.exec(marker)
  return numbered ? `${Number(numbered[1]) + 1}${numbered[2]}` : marker
}

/**
 * ↩ in a list item (smart lists, Liam, 28 Dec): the next item, with what was after the cursor in
 * it; on an empty item, the end of the list (or one level out, if it's nested), so a second ↩
 * sends. Before the marker, a line above it. Null off a list, to send.
 */
function listEnter(text: string, start: number, end: number): ComposerEdit | null {
  const item = itemAt(text, start)
  if (!item || end > item.to) return null
  if (start <= item.from + item.indent.length) return caret(start, end, '\n', start + 1)
  if (start === end && !text.slice(item.content, item.to).trim()) {
    if (item.indent) {
      // Out to the item it's nested in.
      const parent = itemAbove(text, item.from, (above) => above.indent.length < item.indent.length)
      const out = parent?.indent ?? ''
      return caret(item.from, item.from + item.indent.length, out, start - (item.indent.length - out.length))
    }
    return caret(item.from, item.to, '', item.from)
  }
  const insert = `\n${item.indent}${nextMarker(item.marker)} ${item.task ? '[ ] ' : ''}`
  // What moves to the new item starts at its first word.
  const spaces = /^ */.exec(text.slice(end, item.to))![0].length
  return caret(start, end + spaces, insert, start + insert.length)
}

/**
 * Tab and ⇧Tab on list items: nest the selected items under the text of the item above (`- `
 * two spaces in, `1. ` three, `10. ` four), which Markdown needs to see them as nested, or bring
 * them back out to the level of the item they're in. Selected lines all move by the first one's
 * step; an item's children move only if they're selected too. A numbered item nested starts its own list at 1. Null unless every line is an item (or blank).
 */
function listIndent(text: string, start: number, end: number, outdent: boolean): ComposerEdit | null {
  const lineStart = text.lastIndexOf('\n', start - 1) + 1
  const last = end > start && text[end - 1] === '\n' ? end - 1 : end
  const lineEnd = text.indexOf('\n', last) === -1 ? text.length : text.indexOf('\n', last)
  const lines = text.slice(lineStart, lineEnd).split('\n')
  let at = lineStart
  const items = lines.map((line) => {
    const item = line.trim() ? itemAt(text, at) : null
    at += line.length + 1
    return item
  })
  if (lines.some((line, i) => line.trim() && !items[i])) return null
  const first = items.find((item) => item)!
  const parent = itemAbove(text, first.from, (above) => above.indent.length < first.indent.length)
  const sibling = itemAbove(text, first.from, (above) => above.indent.length <= first.indent.length)
  const shift = outdent
    ? first.indent.length - (parent?.indent.length ?? 0)
    : sibling?.indent.length === first.indent.length
      ? sibling.width
      : first.width
  const changed = lines.map((line, i) => {
    const item = items[i]
    if (!item) return line
    if (outdent) return line.slice(Math.min(shift, item.indent.length))
    return ' '.repeat(shift) + line.replace(/^( *)\d+([.)])/, '$11$2')
  })
  const insert = changed.join('\n')
  const firstShift = changed[0]!.length - lines[0]!.length
  const selectStart = start === lineStart && start !== end ? lineStart : Math.max(lineStart, start + firstShift)
  const selectEnd = start === end ? selectStart : end + (insert.length - (lineEnd - lineStart))
  return { from: lineStart, to: lineEnd, insert, selectStart, selectEnd }
}

const INDENT = '  '

/**
 * What Tab (or ⇧Tab, `outdent`) does inside a code block: with nothing selected, add two spaces
 * at the cursor, or take up to two off the start of its line; with lines selected, indent or
 * outdent each of them. On list items, nests them (`listIndent`). Elsewhere null, where Tab moves
 * on as it does now.
 */
export function indentEdit(text: string, start: number, end: number, outdent: boolean): ComposerEdit | null {
  const block = blockAt(text, start)
  if (!block) return listIndent(text, start, end, outdent)
  if (block.open !== blockAt(text, end)?.open) return null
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
