/**
 * Comments on a reply's diff (the Changed row's Review): each line of a unified diff with the line
 * numbers it has in the old and new file, and your comments as one message for the agent, saying
 * where each is so it can find the line.
 */

export interface DiffLine {
  text: string
  kind: 'added' | 'removed' | 'context' | 'hunk'
  /** Its line in the file after the change, for added and unchanged lines. */
  newLine?: number
  /** Its line in the file before, for removed lines. */
  oldLine?: number
}

export interface ReviewComment {
  file: string
  line: DiffLine
  text: string
}

/** Headers git writes above a file's hunks, which say nothing a reader needs. */
const HEADER = /^(diff --git|index |--- |\+\+\+ |new file mode|deleted file mode|similarity |rename )/

/** A unified diff's lines, numbered as the files have them. */
export function diffLines(diff: string): DiffLine[] {
  let oldAt = 0
  let newAt = 0
  // The diff's last newline ends its last line; it isn't a line of its own.
  return diff
    .replace(/\n$/, '')
    .split('\n')
    .flatMap((text): DiffLine[] => {
      if (HEADER.test(text)) return []
      const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(text)
      if (hunk) {
        oldAt = Number(hunk[1])
        newAt = Number(hunk[2])
        return [{ text, kind: 'hunk' }]
      }
      if (text.startsWith('@@')) return [{ text, kind: 'hunk' }]
      if (text.startsWith('+')) return [{ text, kind: 'added', newLine: newAt++ }]
      if (text.startsWith('-')) return [{ text, kind: 'removed', oldLine: oldAt++ }]
      if (text.startsWith('\\')) return [] // "\ No newline at end of file"
      return [{ text, kind: 'context', newLine: newAt++, oldLine: oldAt++ }]
    })
}

/** Where a comment is, as the agent can find it: "src/a.ts:12", or the line it took out. */
const where = ({ file, line }: ReviewComment): string =>
  line.newLine !== undefined ? `${file}:${line.newLine}` : `${file}, removed line ${line.oldLine}`

/** Your comments as one message: each with where it is and the line it's on. */
export function reviewMessage(comments: ReviewComment[]): string {
  const each = comments.map(
    (c) => `- \`${where(c)}\` (\`${c.line.text.slice(0, 120).trim() || ' '}\`): ${c.text.trim()}`,
  )
  return `Comments on your changes:\n\n${each.join('\n')}`
}
