/**
 * Links to code in replies (Liam: "Can the AI in the reply return a link to code (file and line
 * number), and clicking it can open in your default editor"). A model points at code as
 * `[app.ts:42](src/app.ts:42)`, `[app.ts](/Users/me/app/src/app.ts#L42)`, a `file://` link, or
 * plain `` `src/app.ts:42` ``. Each opens the file at that line in the editor Settings picks. A
 * path that isn't absolute starts at the chat's folder.
 */

export interface CodeLink {
  /** As written: absolute, from the home folder (`~/…`), or from the chat's folder. */
  path: string
  /** The line to open at, from 1, or null for the top. */
  line: number | null
  /** The column on that line, from 1, or null. */
  column: number | null
}

/** `:42`, `:42:7` or `:42-50` at the end: a line, a column, or a range opened at its first line. */
const LINE_SUFFIX = /:(\d+)(?::(\d+)|-\d+)?$/
/** GitHub's way, `#L42`, `#L42C7` or `#L42-L50`, which models copy. */
const LINE_FRAGMENT = /^L(\d+)(?:C(\d+))?(?:-L?\d+(?:C\d+)?)?$/i

/** A scheme at the start: `https:`, `vscode:`. `app.ts:42` reads as one too, so it's checked for. */
const SCHEME = /^([a-z][a-z\d+.-]*):/i

/**
 * Endings that are web addresses or hosts, not files: `example.com:8080` isn't line 8080 of a
 * file, nor `db.internal:5432`.
 */
const WEB_ENDINGS = new Set(
  (
    'com org net io dev app ai co uk edu gov local internal lan home corp localhost test example svc ' +
    'cluster intranet'
  ).split(' '),
)

/**
 * A file's name: an ending that starts with a letter (`app.ts`, `clip.mp4`, never `127.0.0.1`), a
 * dotfile (`.env`), or one of the files that have no ending.
 */
const FILE_NAME = /^[^\s:<>"`]+\.[A-Za-z][A-Za-z\d]{0,9}$/
const DOTFILE = /^\.\w[\w.-]*$/
const NO_ENDING = new Set(['Makefile', 'Dockerfile', 'Gemfile', 'Rakefile', 'Procfile', 'Justfile', 'LICENSE'])

const number = (text: string | undefined): number | null => {
  const n = text === undefined ? NaN : Number(text)
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

/** Splits a trailing line (and column) off a path. */
function splitLine(written: string): CodeLink | null {
  const match = LINE_SUFFIX.exec(written)
  const path = match ? written.slice(0, match.index) : written
  if (!path) return null
  return { path, line: number(match?.[1]), column: match ? number(match[2]) : null }
}

/**
 * Whether `path` names a file (`src/app.ts`, `/a/b.md`, `~/x.md`, `./run.sh`, `.env`), not a word,
 * a folder, a host (`127.0.0.1`, `db.internal`) or a web address without its scheme
 * (`npmjs.com/package/zod`). A link to a folder or a page on a site (`/docs/intro`) isn't one.
 */
function namesFile(path: string): boolean {
  if (!path || /[\s<>"`]/.test(path) || path.startsWith('//')) return false
  const parts = path.split('/')
  const last = parts.at(-1)!
  if (!FILE_NAME.test(last) && !DOTFILE.test(last) && !NO_ENDING.has(last)) return false
  // The host at the start: the name itself (`example.com`), or its first folder (`npmjs.com/…`).
  const host = /^(\/|~\/|\.\.?\/)/.test(path) ? '' : parts[0]!
  return !(/^[\w-]+(\.[\w-]+)+$/.test(host) && WEB_ENDINGS.has(host.split('.').at(-1)!.toLowerCase()))
}

/**
 * The code a reply's link points at, or null when it isn't a link to a file: a web page, another
 * app's link, a footnote. Takes `file://` links, and paths with no scheme, with a line as
 * `:42`, `:42:7` or `#L42`.
 */
export function parseCodeLink(href: string): CodeLink | null {
  const written = href.trim()
  if (!written || written.startsWith('#')) return null
  const scheme = SCHEME.exec(written)?.[1]?.toLowerCase()
  if (scheme === 'file') return fileUrl(written)
  // `app.ts:42` and `Makefile:12` parse as schemes; what follows a real one isn't only a line.
  // (`tel:123` is, but `tel` isn't a file's name, so namesFile turns it away.)
  if (scheme && !/^[^:/]+:\d+(:\d+|-\d+)?$/.test(written)) return null
  const [beforeHash, hash] = splitHash(written)
  const fromHash = hash === null ? null : LINE_FRAGMENT.exec(hash)
  // Any other `#…` is a heading in a Markdown file, opened at the top.
  const link = fromHash
    ? { path: beforeHash, line: number(fromHash[1]), column: number(fromHash[2]) }
    : splitLine(beforeHash)
  if (!link) return null
  // Checked as written, where a space is `%20`: a bare space means it's prose, not a path.
  if (!namesFile(link.path)) return null
  return { ...link, path: decode(link.path) }
}

function fileUrl(href: string): CodeLink | null {
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return null
  }
  // A file on another computer (`file://server/…`) isn't one an editor here can open.
  if (url.hostname && url.hostname !== 'localhost') return null
  const fromHash = LINE_FRAGMENT.exec(url.hash.slice(1))
  const path = decode(url.pathname)
  if (!path || path === '/') return null
  if (fromHash) return { path, line: number(fromHash[1]), column: number(fromHash[2]) }
  return splitLine(path)
}

function splitHash(text: string): [string, string | null] {
  const at = text.indexOf('#')
  return at < 0 ? [text, null] : [text.slice(0, at), text.slice(at + 1)]
}

function decode(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

/**
 * The code inline code names when that's all it holds, as Claude Code writes `src/app.ts:42`, or
 * null. Stricter than a link's address, as most inline code isn't a path: it needs a folder in it
 * or a line after it (`app.ts:42`), so `react@18.3.1`, `localhost:3000`, `127.0.0.1:8080` and
 * `@types/node` stay code.
 */
export function codeLinkIn(text: string): CodeLink | null {
  const said = text.trim()
  if (!said || /\s|:\/\//.test(said)) return null
  const link = splitLine(said)
  if (!link || (!link.path.includes('/') && link.line === null)) return null
  return parseCodeLink(said)
}

/** Where a link to code goes, for its tooltip: `src/app.ts, line 42`. */
export function codeLinkPlace(link: CodeLink): string {
  if (link.line === null) return link.path
  return `${link.path}, line ${link.line}${link.column === null ? '' : `, column ${link.column}`}`
}
