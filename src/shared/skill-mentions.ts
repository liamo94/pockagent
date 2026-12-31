import { markdownCodeRanges } from './maths'

/**
 * Skills named with `$` (as Codex names them): `$review` in a message sends the review skill with
 * it, as picking it from the `$` menu does. The composer draws one as a link; once sent, the
 * message shows it as one too. See docs/concepts/skills.md.
 */

/** How a skill is written in a message: `$review`. */
export const writtenSkill = (name: string): string => `$${name}`

/** The characters a skill's name is typed with after `$`. */
const NAME = '[\\w:.-]'

/** Whether `at` is inside code (a fence or backticks), where `$` is the code's. */
const inCode = (text: string, at: number): boolean =>
  markdownCodeRanges(text).some(([from, to]) => at >= from && at < to)

/**
 * The `$` being typed at `caret`, for the `$` menu: where the `$` is and what's typed after it.
 * Only at the start of the text or after a space, a new line or `(`, and only before a lowercase
 * letter or nothing yet, so `$5` and `$HOME` stay text. A second `$` (`$x$`, maths) ends it.
 */
export function skillAt(text: string, caret: number): { start: number; query: string } | null {
  const match = new RegExp(`(^|[\\s(])\\$([a-z]${NAME}*)?$`).exec(text.slice(0, caret))
  if (!match) return null
  const start = match.index + match[1]!.length
  return inCode(text, start) ? null : { start, query: match[2] ?? '' }
}

/** A pattern for `$name` for each of `names`, at a word's start and followed by `after`. */
function namesPattern(names: Iterable<string>, after: string): RegExp | null {
  const forms = [...new Set(names)]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return forms.length ? new RegExp(`(^|[\\s(])\\$(${forms.join('|')})${after}`, 'g') : null
}

/**
 * The skills of `names` that `text` names, each once, in order: `$name` followed by a space, a new
 * line or the end, as typing one by hand counts. Not in code.
 */
export function skillsNamed(text: string, names: Iterable<string>): string[] {
  const pattern = namesPattern(names, '(?=\\s|$)')
  if (!pattern) return []
  const found: string[] = []
  for (const match of text.matchAll(pattern)) {
    const start = match.index + match[1]!.length
    if (!inCode(text, start) && !found.includes(match[2]!)) found.push(match[2]!)
  }
  return found
}

/**
 * The skill named just before `at`, as when you've just typed a space after `$review`: its name,
 * if it's one of `names`.
 */
export function skillBefore(text: string, at: number, names: Iterable<string>): string | null {
  const match = new RegExp(`(^|[\\s(])\\$(${NAME}+)$`).exec(text.slice(0, at))
  if (!match) return null
  const known = new Set(names)
  return known.has(match[2]!) && !inCode(text, match.index + match[1]!.length) ? match[2]! : null
}

/** Characters Markdown may read as more than text, written as character references. */
const asText = (text: string): string => text.replace(/[!-/:-@[-`{-~]/g, (c) => `&#${c.charCodeAt(0)};`)

/** Where a skill's link in a sent message goes: the message list opens its SKILL.md. */
export const SKILL_HREF = '#pockagent-skill:'

/** The skill a link in a message is to, or null. */
export const skillOfHref = (href: string): string | null =>
  href.startsWith(SKILL_HREF) ? decodeURIComponent(href.slice(SKILL_HREF.length)) || null : null

/** The skills of `names` that `markdown` writes as `$name` (linkSkillMentions links them). */
export const skillsWritten = (markdown: string, names: string[]): string[] =>
  names.filter((name) => linkSkillMentions(markdown, [name]) !== markdown)

/**
 * `markdown` with each `$name` of a skill sent with the message (`names`) written as a link to it,
 * as the composer drew it: the message list's icon stands where the `$` was. Not in code, which
 * shows what you typed.
 */
export function linkSkillMentions(markdown: string, names: string[]): string {
  // Not `$reviewer` for `review`; `$review.` ends a sentence.
  const pattern = namesPattern(names, '(?![\\w:-]|\\.\\w)')
  if (!pattern) return markdown
  return markdown.replace(pattern, (whole, before: string, name: string, offset: number) =>
    inCode(markdown, offset + before.length)
      ? whole
      : `${before}[${asText(name)}](${SKILL_HREF}${encodeURIComponent(name)})`,
  )
}
