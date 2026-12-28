import { folderName, inHiddenFolder } from './folders'
import type { MessagePart } from './types'

/**
 * Noticing a chat wants a project (Liam, 28 December 2026). A chat with no project can't see or
 * change any files. When you clearly want to work on a folder on your Mac, the system prompt asks
 * the model to end its reply with `[[link-project: NAME]]`, NAME being the folder as you call it.
 * pockagent takes the marker out and shows a note offering to link the folder it matches, then
 * carry on there. Only you link it: the note is a button, never a link made for you. As with 9.17's
 * `[[needs-harness]]`, it's the model's own signal rather than a guess from your words.
 */
export const LINK_PROJECT_START = '[[link-project:'

/** The longest name a marker can carry: a folder's name or a path, not a paragraph. */
const MAX_NAME = 200

/** A whole marker on the reply's last line, and the name in it. */
const MARKER = new RegExp(`(?:^|\\n)[ \\t]*\\[\\[link-project:[ \\t]*([^\\]\\n]{1,${MAX_NAME}}?)[ \\t]*\\]\\]\\s*$`)

/** Whether `text` ends inside an open ``` block, where a marker is the reply's code, not a signal. */
const inCodeBlock = (text: string): boolean => (text.match(/^[ \t]*(```|~~~)/gm)?.length ?? 0) % 2 === 1

/**
 * `text` without a link-project marker on its last line, and the name it carried. While the reply
 * streams, a last line that's partway into one (`[[li`, `[[link-project: pock`) is held back too,
 * so the marker never shows; it's shown once it turns out to be something else. Not in a code
 * block, so a reply that quotes the marker keeps it.
 */
export function withoutLinkMarker(text: string): { text: string; name: string | null } {
  const whole = text.match(MARKER)
  if (whole?.[1] && !inCodeBlock(text.slice(0, whole.index))) {
    return { text: text.slice(0, whole.index).trimEnd(), name: whole[1].trim() }
  }
  const line = text.slice(text.lastIndexOf('\n') + 1)
  const start = line.trimStart()
  const partway =
    start.length >= 3 &&
    (LINK_PROJECT_START.startsWith(start) ||
      (start.startsWith(LINK_PROJECT_START) && /^[^\]\n]*\]?$/.test(start.slice(LINK_PROJECT_START.length))))
  if (partway && !inCodeBlock(text.slice(0, text.length - line.length))) {
    return { text: text.slice(0, text.length - line.length).trimEnd(), name: null }
  }
  return { text, name: null }
}

/** A finished reply's parts without the marker (on its last text part), and the name it carried. */
export function takeLinkMarker(parts: MessagePart[]): { parts: MessagePart[]; name: string | null } {
  const last = parts.findLastIndex((p) => p.type === 'text')
  const part = parts[last]
  if (part?.type !== 'text') return { parts, name: null }
  const { text, name } = withoutLinkMarker(part.text)
  if (!name) return { parts, name: null }
  return { parts: parts.map((p, i) => (i === last ? { ...part, text } : p)), name }
}

/**
 * The folder a marker's name means, among `known`: the folders you've used, newest first, and your
 * projects (a project by its name too). A path matches only one of those, so text from a page
 * can't make the note offer any folder on your Mac; a name matches a folder's own name, ignoring
 * case and spaces, dashes and underscores. Folders in a hidden folder (`~/.t3/worktrees/…`) are
 * left out, as Link project… leaves them out of Recent. Null when nothing matches.
 */
export function matchProject(
  name: string,
  known: { folders: string[]; projects: { name: string; folder: string }[] },
  home: string,
): string | null {
  const typed = name.trim().replace(/^["'`]+|["'`]+$/g, '')
  if (!typed) return null
  const folders = [...known.projects.map((p) => p.folder), ...known.folders].filter((f) => !inHiddenFolder(f))
  if (typed.startsWith('/') || typed.startsWith('~')) {
    const full = (typed === '~' ? home : typed.startsWith('~/') ? `${home}/${typed.slice(2)}` : typed).replace(
      /\/+$/,
      '',
    )
    return folders.find((f) => f.replace(/\/+$/, '') === full) ?? null
  }
  const plain = (s: string): string => s.toLowerCase().replace(/[\s_-]+/g, '')
  const wanted = plain(typed)
  const project = known.projects.find((p) => plain(p.name) === wanted && !inHiddenFolder(p.folder))
  return project?.folder ?? folders.find((f) => plain(folderName(f)) === wanted) ?? null
}
