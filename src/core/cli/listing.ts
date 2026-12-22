import type { CliLine } from '@shared/cli'

type Found = Extract<CliLine, { type: 'found' }>

/** Bold and dim in a terminal; nothing elsewhere, so a file or a pipe gets plain text. */
export interface Styles {
  bold: (text: string) => string
  dim: (text: string) => string
}

export const PLAIN: Styles = { bold: (t) => t, dim: (t) => t }
export const TERMINAL: Styles = { bold: (t) => `\x1b[1m${t}\x1b[22m`, dim: (t) => `\x1b[2m${t}\x1b[22m` }

/** When a chat was last used, short: the time today, the day this year, else the day and year. */
export function shortWhen(at: number, now: number): string {
  const date = new Date(at)
  const today = new Date(now)
  if (date.toDateString() === today.toDateString())
    return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  const day = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  return date.getFullYear() === today.getFullYear() ? day : `${day} ${date.getFullYear()}`
}

/**
 * `pockagent search`'s chats (CLI review): each one's title and when, what matched (the match in
 * bold, where search marked it with [[ ]]), and its ID, for `show` and `--chat`. A blank line
 * between them.
 */
export function foundText(found: Found[], now: number, style: Styles): string {
  return found
    .map((f) => {
      const when = `${shortWhen(f.lastActiveAt, now)}${f.done ? ' · Done' : ''}`
      const lines = [`${style.bold(f.title)} ${style.dim(`· ${when}`)}`]
      // On one line, whatever lines what matched spans.
      if (f.snippet)
        lines.push(
          `  ${f.snippet.replace(/\s+/g, ' ').replace(/\[\[(.*?)\]\]/g, (_, match: string) => style.bold(match))}`,
        )
      lines.push(`  ${style.dim(f.id)}`)
      return lines.join('\n')
    })
    .join('\n\n')
}

/**
 * Lists as zsh's `_describe` reads them, for completion: `value:about` a line, with the colons in
 * a value escaped (a local model's "llama3:8b").
 */
export function completionLines(lines: CliLine[]): string {
  const escape = (value: string): string => value.replaceAll('\\', '\\\\').replaceAll(':', '\\:')
  return lines
    .flatMap((l) => {
      if (l.type === 'model') return [`${escape(l.id)}:${l.name}${l.isDefault ? ' (default)' : ''}`]
      if (l.type === 'saved-prompt') return [`${escape(l.name)}:${l.shaped ? 'answers as JSON' : 'saved prompt'}`]
      return []
    })
    .join('\n')
}
