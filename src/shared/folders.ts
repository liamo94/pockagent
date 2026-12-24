import { audioType } from './audio'
import { CHARS_PER_TOKEN, IMAGE_TOKENS, roomToSend } from './token-estimate'
import type { ModelInfo } from './types'

/**
 * Folders: attached as a file tree plus the files you tick. Main lists the folder
 * (core/ai/context/folder.ts) and the model gets the tree as text, with each ticked file as an
 * attachment of its own, named by its path in the folder. See docs/concepts/context.md.
 */

/** One thing in a folder, as the picker and the tree show it. */
export interface FolderEntry {
  /** Its path inside the folder, with `/` between names. */
  path: string
  dir: boolean
  /** In bytes; 0 for a folder. */
  size: number
  /** A folder that .gitignore or the built-in list ignores: listed, not looked into. */
  ignored?: boolean
  /** A symlink: listed, not followed, so it can't lead outside the folder or round in a loop. */
  link?: boolean
}

/** When a file last changed (ms) and its size, to tell whether it changed since it was read (8.12). */
export interface FileStamp {
  at: number
  size: number
}

/** A folder main has listed, from ⌘K, a drop or `@path`. */
export interface FolderListing {
  /** Main's handle on the folder, for reading the files you tick. */
  id: string
  name: string
  entries: FolderEntry[]
  /** What the model gets: the tree as text, without the folder's full path. */
  tree: string
  /** Listing stopped at its limit, so some entries are missing. */
  truncated: boolean
}

/** The most files you can tick in one folder. */
export const MAX_FOLDER_FILES = 200

/**
 * The share of a model's room the files you tick can take together, as for PDFs (shared/pdf.ts):
 * the chat is compacted at 90%, so the files alone never set that off.
 */
export const FOLDER_ROOM_SHARE = 0.5

/** How many tokens of ticked files `model` takes, or null when its limits aren't known. */
export function folderTokenLimit(model: Pick<ModelInfo, 'limits'> | undefined): number | null {
  return model?.limits ? Math.floor(roomToSend(model.limits) * FOLDER_ROOM_SHARE) : null
}

const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
const extensionOf = (path: string): string => /\.([^./]+)$/.exec(nameOf(path))?.[1]?.toLowerCase() ?? ''

const IMAGES = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp'])
const DOCUMENTS = new Set(['docx', 'xlsx', 'pptx'])
/** Files nothing can attach. Anything else might be text; it's checked when it's read. */
const BINARY = new Set(
  (
    'heic heif bmp tif tiff ico icns psd ai sketch fig raw cr2 nef ' +
    'mp3 wav aac m4a flac ogg opus aiff mp4 mov m4v avi mkv webm ' +
    'zip gz tgz bz2 xz 7z rar tar dmg pkg iso jar war apk ipa ' +
    'exe dll so dylib a o obj lib class pyc pyo wasm node bin dat ' +
    'woff woff2 ttf otf eot sqlite sqlite3 db lockb ' +
    'doc xls ppt pages numbers key odt ods odp'
  ).split(' '),
)

export type FolderFileKind = 'image' | 'pdf' | 'document' | 'audio' | 'text' | 'binary'

/** What a file in a folder would attach as, going by its name. */
export function folderFileKind(path: string): FolderFileKind {
  const extension = extensionOf(path)
  if (IMAGES.has(extension)) return 'image'
  if (extension === 'pdf') return 'pdf'
  if (DOCUMENTS.has(extension)) return 'document'
  if (audioType(path)) return 'audio'
  return BINARY.has(extension) ? 'binary' : 'text'
}

/** Files that often hold keys or passwords. The picker warns, and ticking their folder skips them. */
export function mayHoldSecrets(path: string): boolean {
  const name = nameOf(path).toLowerCase()
  if (/^\.env(\..+)?$/.test(name)) return !/\.(example|sample|template|dist)$/.test(name)
  if (/^id_(rsa|dsa|ecdsa|ed25519)$/.test(name)) return true
  if (['.netrc', '.npmrc', '.pypirc', '.pgpass', '.git-credentials', 'credentials', 'credentials.json'].includes(name))
    return true
  return ['pem', 'key', 'p12', 'pfx', 'keystore', 'jks'].includes(extensionOf(name))
}

const LOCKFILES = new Set(
  (
    'package-lock.json pnpm-lock.yaml yarn.lock bun.lock npm-shrinkwrap.json cargo.lock gemfile.lock ' +
    'poetry.lock uv.lock pipfile.lock composer.lock podfile.lock package.resolved go.sum flake.lock ' +
    'mix.lock pubspec.lock'
  ).split(' '),
)

/** Long generated files: listed and tickable, but ticking their folder skips them. */
export const isLockfile = (path: string): boolean => LOCKFILES.has(nameOf(path).toLowerCase())

/**
 * Whether you can tick it: a file, not ignored or a link, of a kind that can be attached. Audio
 * costs money to transcribe, so it's attached on its own.
 */
export const canTick = (entry: FolderEntry): boolean =>
  !entry.dir && !entry.ignored && !entry.link && !['binary', 'audio'].includes(folderFileKind(entry.path))

/** Whether ticking a folder ticks this file too. */
export const ticksWithFolder = (entry: FolderEntry): boolean =>
  canTick(entry) && !mayHoldSecrets(entry.path) && !isLockfile(entry.path)

/**
 * About how many tokens a ticked file adds, before it's read: a text file by its size, an image as
 * a full-size one. PDFs and Office files give null; their text is only known once main reads them.
 */
export function folderFileTokens(entry: FolderEntry, folderName: string): number | null {
  const kind = folderFileKind(entry.path)
  if (kind === 'image') return IMAGE_TOKENS
  if (kind !== 'text') return null
  // As buildContext wraps it: <file name="folder/path">…</file>.
  return Math.ceil((entry.size + folderName.length + entry.path.length + 21) / CHARS_PER_TOKEN)
}

/**
 * `@path` in a message, to attach a folder or file: `@~/dev/app`, `@/tmp/notes.txt`,
 * `@Documents/report.pdf` (from your home folder), or `@"~/My Folder"` for a path with spaces. A
 * bare `@name` needs a `/` to count, so `@liam` stays a name, unless it's a file's lines:
 * `@README.md:41-44` (Link code, 8.3), as the `@` menu writes a file and you add the lines after.
 * `@https://…` attaches a page (shared/pages.ts).
 */
const MENTION =
  /(^|[\s`(])@(?:"([^"\n]+)"|((?:https?:\/\/|~|\/|[\w.-]+\/)[^\s`"]*|[\w-][\w.-]*\.\w+:\d+(?:-\d+)?(?![\w:-])))/g

export interface Mention {
  /** The path as typed, without `@` or quotes. */
  path: string
  /** Where `@` is, and where the mention ends. */
  start: number
  end: number
}

/** Every `@path` in the text. Trailing punctuation, like the full stop ending a sentence, is left off. */
export function findMentions(text: string): Mention[] {
  const found: Mention[] = []
  for (const match of text.matchAll(MENTION)) {
    const start = match.index + match[1]!.length
    if (match[2]) {
      found.push({ path: match[2], start, end: start + match[2].length + 3 })
      continue
    }
    const path = match[3]!.replace(/[.,;:!?)'\]]+$/, '')
    if (path && path !== '~/' && path !== '/') found.push({ path, start, end: start + path.length + 1 })
  }
  return found
}

/** How an attached `@path` is written once renamed: `@name`, or `@"name"` with a space in it. */
export const writtenMention = (name: string): string => (/\s/.test(name) ? `@"${name}"` : `@${name}`)

/**
 * How each mention is written when some are chats the `@` menu linked: a chat as `@Its title`,
 * spaces and all, with no quotes. Only titles it linked are looked for, so the spaces can't run on
 * into the words after.
 */
export const writtenWithChats =
  (chats: ReadonlySet<string>) =>
  (name: string): string =>
    chats.has(name) ? `@${name}` : writtenMention(name)

/** A pattern for the `@name` written for each of `names` (`write`), at a word's start, then `after`. */
function namesPattern(
  names: Iterable<string>,
  after: string,
  write: (name: string) => string = writtenMention,
): { pattern: RegExp; written: Map<string, string> } | null {
  const written = new Map([...names].map((name) => [write(name), name]))
  if (written.size === 0) return null
  const forms = [...written.keys()]
    .sort((a, b) => b.length - a.length)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return { pattern: new RegExp(`(^|[\\s\`(])(${forms.join('|')})${after}`, 'g'), written }
}

/**
 * The text in pieces, each `@name` written for one of `names` (`write`) a piece of its own
 * with `mention` set, so the composer can draw what a mention attached as a link in place of a
 * chip. A bare name counts here, `@ROADMAP.md`, since it's one that attached.
 */
export function splitMentions(
  text: string,
  names: Iterable<string>,
  write: (name: string) => string = writtenMention,
): { text: string; mention?: string }[] {
  // Not followed by a line number: `@README.md:41` is the lines, not the file.
  const found = namesPattern(names, `(?=$|[\\s\`.,;!?)'\\]]|:(?!\\d))`, write)
  if (!found) return text ? [{ text }] : []
  const pieces: { text: string; mention?: string }[] = []
  let from = 0
  for (const match of text.matchAll(found.pattern)) {
    const start = match.index + match[1]!.length
    if (start > from) pieces.push({ text: text.slice(from, start) })
    pieces.push({ text: match[2]!, mention: found.written.get(match[2]!)! })
    from = start + match[2]!.length
  }
  if (from < text.length) pieces.push({ text: text.slice(from) })
  return pieces
}

/**
 * Every `@path` in the text, as findMentions finds them, and lines added after one of `names`
 * that attached (`@Makefile:10`, `@"My Notes.md":3-5`), which it misses for a bare or quoted name.
 */
export function mentionsWith(text: string, names: Iterable<string>): Mention[] {
  const found = findMentions(text)
  const lines = namesPattern(names, `:(\\d+(?:-\\d+)?)(?![\\w:-])`)
  if (!lines) return found
  for (const match of text.matchAll(lines.pattern)) {
    const start = match.index + match[1]!.length
    const end = start + match[2]!.length + 1 + match[3]!.length
    // A quoted name is found without its lines, `@"My Notes.md"`: these take its place.
    const at = found.findIndex((m) => m.start === start)
    if (at !== -1 && found[at]!.end >= end) continue
    if (at !== -1) found.splice(at, 1)
    found.push({ path: `${lines.written.get(match[2]!)!}:${match[3]!}`, start, end })
  }
  return found.sort((a, b) => a.start - b.start)
}

/** The `@path` that ends right before `at`, as when you've just typed a space after it. */
export const mentionBefore = (text: string, at: number, names: Iterable<string> = []): Mention | null =>
  mentionsWith(text.slice(0, at), names).find((m) => m.end === at) ?? null

/**
 * Writes each `@path` for `path` as `@name`, once what's there has attached, so the model sees the
 * name the attachment has rather than a full path with your username in it. A caret at `caret`
 * stays where it was in the text around it; one inside the mention goes after it. `mentions`: the
 * text's, when there are more than findMentions sees (mentionsWith).
 */
export function renameMentions(
  text: string,
  path: string,
  name: string,
  caret: number | null = null,
  mentions: Mention[] = findMentions(text),
): { text: string; caret: number | null } {
  const written = writtenMention(name)
  let renamed = ''
  let from = 0
  let moved = caret
  for (const m of mentions) {
    if (m.path !== path) continue
    renamed += text.slice(from, m.start) + written
    if (caret !== null && moved !== null && caret >= m.end) moved += written.length - (m.end - m.start)
    else if (caret !== null && caret > m.start) moved = renamed.length
    from = m.end
  }
  return { text: renamed + text.slice(from), caret: moved }
}

/** A full path as you'd type it, with your home folder as `~`: `~/dev/pockagent`. */
export function shortPath(path: string, home: string): string {
  if (!home || home === '/') return path
  if (path === home) return '~'
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path
}

/** A folder's own name, the last part of its path: `pockagent` for `~/dev/pockagent`. */
export const folderName = (path: string): string => path.replace(/\/+$/, '').split('/').pop() || path

/**
 * Whether what you typed in Link folder… is a path to go to (`~/dev`, `../x`, `apps/item`)
 * rather than words to search the recent folders for.
 */
/**
 * A path typed in Link folder… split where you're browsing (Liam's list): the folder up to its last
 * `/`, and what's typed after it, which picks among that folder's folders. `~/dev/po` is `~/dev/`
 * and `po`.
 */
export function browsePath(typed: string): { dir: string; filter: string } {
  const at = typed.lastIndexOf('/')
  return { dir: typed.slice(0, at + 1), filter: typed.slice(at + 1) }
}

/** The folder above `dir`, as typed: `~/dev/x/` goes to `~/dev/`, `~/` to the folder your home is in, `/` stays. */
export function folderAbove(dir: string, home: string): string {
  const trimmed = dir.replace(/\/+$/, '')
  if (trimmed === '~') return `${home.replace(/\/[^/]+\/?$/, '')}/`
  if (!trimmed) return '/'
  const at = trimmed.lastIndexOf('/')
  return at < 0 ? dir : trimmed.slice(0, at + 1)
}

/**
 * In Link folder…, whether ⌘⌫ forgets the highlighted recent folder (Liam's list): with nothing typed after the path, where ⌫
 * goes up a folder rather than deleting. Otherwise it deletes the line, as in any text field.
 */
export const forgetsWithKeys = (query: string): boolean => query === '' || query.endsWith('/')

/**
 * Link folder…'s Earlier, below Choose in Finder… (Liam's list): the folders you've used that
 * Recent doesn't show, newest first, or none while something's typed (typing searches them all).
 * Not those in the folder you're browsing (`browsed`), which are its rows already: one there goes
 * in on ↩, one here links, and two rows that look the same shouldn't do different things.
 */
export function earlierFolders(used: string[], shown: string[], typed: boolean, browsed?: string): string[] {
  if (typed) return []
  const inBrowsed = (path: string): boolean =>
    browsed !== undefined && path.replace(/\/[^/]+\/?$/, '') === browsed.replace(/\/+$/, '')
  return used.filter((path) => !shown.includes(path) && !inBrowsed(path))
}

/** Whether a path is in, or is, a hidden folder (a name starting with `.`), like `~/.t3/worktrees/x`. */
export const inHiddenFolder = (path: string): boolean => /(^|\/)\.[^/.]/.test(path)

export const looksLikePath = (typed: string): boolean => /^(~|\.{1,2})(\/|$)|^\/|\//.test(typed.trim())

/**
 * The folder path in pasted text, as other apps copy one: Terminal's quotes (`'/a b'`) or escapes
 * (`/a\ b`), a `file://` URL, a line break after it. Null unless it's a whole path, from `/` or
 * `~`, which Link folder… then puts in place of what's typed: pasted after the `~/` it opens with,
 * it had made `~//Users/…`.
 */
export function pastedFolderPath(text: string): string | null {
  let path = text.trim()
  if (path.startsWith('file:///')) {
    try {
      path = decodeURIComponent(new URL(path).pathname)
    } catch {
      return null
    }
  } else {
    const quoted = /^(['"])(.*)\1$/s.exec(path)
    path = quoted ? quoted[2]! : path.replace(/\\(.)/g, '$1')
  }
  return /^(\/|~(\/|$))/.test(path) && !/[\n\r]/.test(path) ? path : null
}

/**
 * Whether the chat's folder changed just before `messages[index]`, the way `cd` would mid-chat:
 * the folder it was written in when that differs from the message before's. A chat linked before
 * its first message hasn't changed.
 */
export function folderChangedTo(
  messages: { folder: string | null }[],
  index: number,
): { folder: string | null } | null {
  const [before, message] = [messages[index - 1], messages[index]]
  return before && message && before.folder !== message.folder ? { folder: message.folder } : null
}

/**
 * The `@` being typed at `caret`, for the `@` menu (8.2): where the `@` is and what's typed after it
 * so far, quoted (`@"My Fo`) or not. Null when the caret isn't in one, it's a link, or lines are
 * being typed after the path (`@src/app.ts:30`, Link code), where the menu has nothing to offer.
 */
export function mentionAt(text: string, caret: number): { start: number; query: string } | null {
  const match = /(^|[\s`(])@(?:"([^"\n]*)|([^\s`"]*))$/.exec(text.slice(0, caret))
  if (!match) return null
  const query = match[2] ?? match[3] ?? ''
  if (/^https?:/i.test(query) || /:\d*(-\d*)?$/.test(query)) return null
  return { start: match.index + match[1]!.length, query }
}

/**
 * How the `@` menu writes a path: as a mention `findMentions` reads, so one in the folder's top
 * level gets `./` (`@./README.md`, not `@README.md`, which could be a name), and one with spaces
 * is quoted.
 */
export function mentionFor(path: string): string {
  const written = path.includes('/') || path.startsWith('~') ? path : `./${path}`
  return /\s/.test(written) ? `@"${written}"` : `@${written}`
}

/**
 * The text with the `@` at `start` (and the rest of its word after `caret`) replaced by `written`,
 * and where the caret goes: just after it.
 */
export function replaceMention(
  text: string,
  start: number,
  caret: number,
  written: string,
): { text: string; caret: number } {
  const end = caret + (/^[^\s]*/.exec(text.slice(caret))?.[0].length ?? 0)
  return { text: text.slice(0, start) + written + text.slice(end), caret: start + written.length }
}
