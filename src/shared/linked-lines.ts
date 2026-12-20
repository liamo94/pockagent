import { locale } from './locale'

/**
 * Link code (8.3): a few lines of a file rather than all of it. `@src/app.ts:30` is one line and
 * `@src/app.ts:30-40` a range (a dash, since editors read `file:30:40` as line 30, column 40).
 * The lines go as a text attachment named `src/app.ts:30-40`, each with its number, copied when
 * you attach them, so the chat still makes sense after the file changes. See
 * docs/concepts/context.md.
 */

/** Lines `from` to `to`, counting from 1, both included. */
export interface LineRange {
  from: number
  to: number
}

/** The most lines one link takes. Past that, attach the file. */
export const MAX_LINKED_LINES = 2000

const WITH_LINES = /^(.+?):(\d+)(?:-(\d+))?$/

/** A path with lines after it (`src/app.ts:30-40`), split into the two. Null for a plain path. */
export function pathAndLines(path: string): { path: string; range: LineRange } | null {
  const match = WITH_LINES.exec(path)
  if (!match) return null
  const a = Number(match[2])
  const b = match[3] ? Number(match[3]) : a
  if (a < 1 || b < 1) return null
  return { path: match[1]!, range: { from: Math.min(a, b), to: Math.max(a, b) } }
}

/** How a range is written after a path: `30`, or `30-40`. */
export const rangeText = ({ from, to }: LineRange): string => (from === to ? `${from}` : `${from}-${to}`)

/** How a range reads: "Line 30", "Lines 30–40". */
export const rangeLabel = ({ from, to }: LineRange): string => (from === to ? `Line ${from}` : `Lines ${from}–${to}`)

/**
 * The lines the model gets, each after its number, lined up: `  9 | …` then ` 10 | …`, so it can
 * say "line 34" and mean the file's line 34.
 */
export function numberedLines(lines: string[], { from, to }: LineRange): string {
  const width = String(to).length
  return lines
    .slice(from - 1, to)
    .map((line, i) => `${String(from + i).padStart(width)} | ${line}`)
    .join('\n')
}

/**
 * The range that fits a file of `count` lines, or why it doesn't: past the end, or more than
 * MAX_LINKED_LINES. A range running past the end stops there.
 */
export function fitRange(range: LineRange, count: number, name: string): LineRange | { error: string } {
  if (range.from > count) return { error: `${name} has ${count} line${count === 1 ? '' : 's'}.` }
  const fitted = { from: range.from, to: Math.min(range.to, count) }
  if (fitted.to - fitted.from + 1 > MAX_LINKED_LINES)
    return { error: `Link up to ${MAX_LINKED_LINES.toLocaleString(locale())} lines, or attach the whole file.` }
  return fitted
}

/** A linked-lines attachment's name (`src/app.ts:30-40`) split into the file's own name and range. */
export function linkedLines(name: string): { file: string; range: LineRange } | null {
  const split = pathAndLines(name)
  return split ? { file: split.path.split('/').pop()!, range: split.range } : null
}

/**
 * A path with lines pasted on its own, as an editor's "Copy path with line" gives it
 * (`src/app.ts:30-40`, `/Users/me/app/x.py:12`), to offer as linked lines. It needs a file name
 * with an extension, so "10:30" or "note:2" isn't one.
 */
export function pastedLines(text: string): string | null {
  const trimmed = text.trim()
  if (/\s/.test(trimmed) || trimmed.startsWith('@')) return null
  const split = pathAndLines(trimmed)
  return split && /(^|\/)[^/]*[^/.]\.[\w]+$/.test(split.path) ? trimmed : null
}
