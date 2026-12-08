/**
 * A long code block streaming in. 5.1 only parses a reply's last block again, but a code block is
 * one block however long it gets, so a 500-line file was parsed and highlighted whole every frame.
 * Instead, while it's open, the UI cuts the code into runs of lines (`codeChunks`), highlights each
 * run once it stops changing, and only redoes the last (`StreamingCode` in Markdown.tsx). Once the block is
 * finished it's rendered whole as before, which also puts right any run that was highlighted
 * without what came before it.
 */

/** A fenced code block (```` ``` ```` or `~~~`) at the start of a block of Markdown. */
export interface FencedCode {
  /** The first word after the opening fence. */
  language?: string
  /** The code so far, without its fences. */
  code: string
  /** Where the block ends, after its closing fence's line; null while it's still open. */
  end: number | null
}

/**
 * Reads `block` as a fenced code block, the way CommonMark does. Null if it isn't one, or its
 * opening line hasn't ended, or its info string has escapes or entities (left to the real parser).
 * A last line that may become the closing fence is left out of the code, so it doesn't flash up.
 */
export function fencedCode(block: string): FencedCode | null {
  const open = /^( {0,3})(`{3,}|~{3,})([^\n]*)\n/.exec(block)
  if (!open) return null
  const [line, indent, fence, info] = open as unknown as [string, string, string, string]
  if ((fence[0] === '`' && info.includes('`')) || /[\\&]/.test(info)) return null
  const language = info.trim().split(/\s+/)[0] || undefined
  const char = fence[0]!
  const closing = new RegExp(`^ {0,3}${char}{${fence.length},}[ \\t]*$`)
  // Content lines lose as many leading spaces as the opening fence had.
  const unindent = new RegExp(`^ {0,${indent.length}}`)
  let code = ''
  let at = line.length
  for (let end = block.indexOf('\n', at); end !== -1; at = end + 1, end = block.indexOf('\n', at)) {
    const text = block.slice(at, end)
    if (closing.test(text)) return { language, code, end: end + 1 }
    code += text.replace(unindent, '') + '\n'
  }
  const rest = block.slice(at)
  if (!new RegExp(`^ {0,3}${char}+[ \\t]*$`).test(rest)) code += rest.replace(unindent, '')
  return { language, code, end: null }
}

/**
 * The code block at the start of a reply's last block, to render a run of lines at a time while it
 * streams in (`StreamingCode`), or null to render the block as Markdown. A ```` ```math ```` block is
 * display maths, not code (rehype-katex draws it), so it renders as maths as it streams, as before.
 */
export function streamingCode(block: string): FencedCode | null {
  const code = fencedCode(block)
  return code && code.language !== 'math' ? code : null
}

/** A run of lines is at least this long before it can end at a blank line… */
const MIN_LINES = 20
/** …and ends here whatever comes next. */
const MAX_LINES = 100

/**
 * Cuts code into runs of lines, joined giving `code` back. A run ends before a line that starts at
 * the margin after a blank line (usually where a function or class starts, so highlighting rarely
 * carries over), once it has `MIN_LINES`, or at `MAX_LINES` regardless. Each cut depends only on the
 * lines before it and the next line's first character, so as code streams in, every run but the
 * last stays the same.
 */
export function codeChunks(code: string): string[] {
  const chunks: string[] = []
  let start = 0
  let lines = 0
  let blank = false
  for (let at = 0; at < code.length;) {
    const newline = code.indexOf('\n', at)
    const line = code.slice(at, newline === -1 ? code.length : newline)
    if (lines >= MAX_LINES || (lines >= MIN_LINES && blank && /^\S/.test(line))) {
      chunks.push(code.slice(start, at))
      start = at
      lines = 0
    }
    lines++
    blank = line.trim() === ''
    if (newline === -1) break
    at = newline + 1
  }
  chunks.push(code.slice(start))
  return chunks
}
