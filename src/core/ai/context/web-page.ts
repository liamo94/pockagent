import { Readability } from '@mozilla/readability'
import { parseHTML } from 'linkedom'
import TurndownService from 'turndown'
import { countWords } from '@shared/audio'
import { runs } from '../../lib/file-name'
import { isWebUrl, MAX_PAGE_CHARS, siteOf, THIN_PAGE_WORDS } from '@shared/pages'
import type { PageInfo } from '@shared/types'

/**
 * Pages from links: fetch a web page and keep what a reader would read. A page's HTML is mostly
 * menus, scripts, ads and footers, which cost tokens and tell the model nothing, so Readability
 * (Firefox's reader view) finds the article, and Turndown writes it as Markdown, which models read
 * well and which keeps headings, lists, links, tables and code. The fetch tool (Phase 9) will use
 * the same reader. See docs/concepts/context.md.
 */

export type FetchedLink =
  | { kind: 'page'; info: PageInfo; text: string }
  /** A link to a file rather than a page: attached as that file. */
  | { kind: 'file'; name: string; mediaType: string; data: Uint8Array }

/** Gives up on a site that doesn't answer in this long. */
const TIMEOUT_MS = 15_000
/** The most HTML read from a page; past it, the page is read as far as it got. */
const MAX_HTML_BYTES = 5 * 1024 * 1024
/** The most a linked file can be: a PDF, the biggest kind, can be 20 MB. */
const MAX_FILE_BYTES = 20 * 1024 * 1024

/**
 * A browser's User-Agent: plenty of sites refuse requests that don't look like one. It still says
 * pockagent at the end. No cookies go with it, so you get what a signed-out visitor gets.
 */
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0 Safari/537.36 pockagent'

const FILE_TYPES = /^(application\/pdf|image\/(png|jpeg|gif|webp)|text\/(plain|markdown|csv)|application\/json)$/

/** Fetches a link you're attaching: a page as its text, or a file as itself. Throws a sentence to show you. */
export async function fetchLink(url: string, fetch: typeof globalThis.fetch = globalThis.fetch): Promise<FetchedLink> {
  if (!isWebUrl(url)) throw new Error(`${url} isn’t a web address pockagent can fetch.`)
  const site = siteOf(url)
  let response: Response
  try {
    response = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
    })
  } catch (error) {
    const timedOut = (error as Error).name === 'TimeoutError'
    throw new Error(timedOut ? `${site} didn’t answer within 15 seconds.` : `${site} couldn’t be reached.`, {
      cause: error,
    })
  }
  if (!response.ok)
    throw new Error(`${site} said ${response.status}${response.statusText ? ` ${response.statusText}` : ''}.`)
  const contentType = response.headers.get('content-type') ?? ''
  const mediaType = contentType.split(';')[0]!.trim().toLowerCase() || 'text/html'
  // Where it ended up after redirects, so relative links and the name are right.
  const finalUrl = response.url || url

  if (mediaType === 'text/html' || mediaType === 'application/xhtml+xml') {
    const bytes = await readBody(response, MAX_HTML_BYTES, false)
    const html = new TextDecoder(charsetOf(contentType, bytes)).decode(bytes)
    return { kind: 'page', ...readPage(html, finalUrl) }
  }
  if (FILE_TYPES.test(mediaType)) {
    const data = await readBody(response, MAX_FILE_BYTES, true)
    return { kind: 'file', name: fileName(finalUrl, mediaType), mediaType, data }
  }
  throw new Error(`${site} sent a ${mediaType} file, which pockagent can’t attach.`)
}

/** A page's article as Markdown, with its title and how many words it has. */
export function readPage(html: string, url: string): { info: PageInfo; text: string } {
  // A <base> makes the article's relative links and images point at the site.
  const { document } = parseHTML(
    html.replace(/<head(\s[^>]*)?>/i, `<head$1><base href="${url.replace(/"/g, '&quot;')}">`),
  )
  const pageTitle = document.title?.trim()
  const article = new Readability(document as unknown as Document).parse()
  const body = article?.content ?? document.body?.innerHTML ?? ''
  const full = toMarkdown(body).trim()
  const text =
    full.length > MAX_PAGE_CHARS
      ? `${full.slice(0, MAX_PAGE_CHARS)}\n\n[The rest of the page is left out: it's too long.]`
      : full
  const words = countWords(full)
  const title = article?.title?.trim() || pageTitle || siteOf(url)
  return { info: { url, title, words, ...(words < THIN_PAGE_WORDS ? { thin: true } : {}) }, text }
}

const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' })
// A form often wraps a whole page (ASP.NET does), so it stays; its controls go.
turndown.remove(['script', 'style', 'noscript', 'iframe', 'button', 'select', 'textarea'])

// Links: one with no text is an icon or a heading's anchor (GitHub's `[](#install)`), so it goes; a
// title is a tooltip (every Wikipedia link has one), so it's left off; a script link keeps its text.
turndown.addRule('link', {
  filter: (node) => node.nodeName === 'A' && !!node.getAttribute('href'),
  replacement: (content, node) => {
    const href = (node as unknown as DomNode).getAttribute('href') ?? ''
    if (!content.trim()) return ''
    if (/^(javascript:|#)/i.test(href)) return content
    return `[${content}](${linkTarget(href)})`
  },
})

/** A link's address as Markdown can hold it, in a table too. */
const linkTarget = (href: string): string =>
  href.replace(/([<>()])/g, '\\$1').replace(/[\s|]/g, encodeURIComponent)

// Images: the model gets no picture from a link to one, so only its description goes, and an
// image without one goes altogether. An image URL can be a hundred tokens.
turndown.addRule('image', {
  filter: 'img',
  replacement: (_content, node) => {
    const alt = ((node as unknown as DomNode).getAttribute('alt') ?? '').replace(/\s+/g, ' ').trim()
    return alt ? `[Image: ${turndown.escape(alt)}]` : ''
  },
})

// List items with one space after the marker, not Turndown's three: "- One", "1. One".
turndown.addRule('listItem', {
  filter: 'li',
  replacement: (content, node) => {
    const item = node as unknown as DomNode
    const list = item.parentNode
    let prefix = '- '
    if (list?.nodeName === 'OL') {
      const start = Number(list.getAttribute('start') ?? 1) || 1
      prefix = `${
        start +
        Array.from(list.childNodes)
          .filter((n) => n.nodeName === 'LI')
          .indexOf(item)
      }. `
    }
    const paragraph = /\n$/.test(content)
    const body = content.replace(/^\n+/, '').replace(/\n+$/, '') + (paragraph ? '\n' : '')
    return prefix + body.replace(/\n/g, `\n${' '.repeat(prefix.length)}`) + (item.nextSibling ? '\n' : '')
  },
})

// Tables as Markdown tables, the first row as the header. Turndown alone runs their cells together.
// A table with another inside it is laying out the page (Hacker News is built of them), so it goes
// as its contents; empty rows and columns, often spacers, are left out.
turndown.addRule('table', {
  filter: 'table',
  replacement: (content, node) => {
    const table = node as unknown as DomNode
    if (within(table, 'TABLE').length > 0) return `\n\n${content}\n\n`
    const cells = within(table, 'TR')
      .map((row) =>
        Array.from(row.childNodes)
          .filter((cell) => cell.nodeName === 'TH' || cell.nodeName === 'TD')
          .flatMap((cell) => {
            const text = cellText(cell).replace(/\s+/g, ' ').trim()
            // A cell across several columns keeps the ones after it under their headings.
            const span = Math.min(Math.max(Number(cell.getAttribute('colspan')) || 1, 1), 20)
            return [text, ...Array<string>(span - 1).fill('')]
          }),
      )
      .filter((row) => row.some(Boolean))
    const width = Math.max(0, ...cells.map((r) => r.length))
    const used = Array.from({ length: width }, (_, i) => cells.some((row) => row[i])).flatMap((on, i) =>
      on ? [i] : [],
    )
    const rows = cells.map((row) => used.map((i) => row[i] ?? ''))
    if (rows.length === 0 || used.length === 0) return ''
    // One column is a list in disguise.
    if (used.length === 1) return `\n\n${rows.map((row) => row[0]).join('\n\n')}\n\n`
    const line = (row: string[]): string => `| ${row.join(' | ')} |`
    return `\n\n${[line(rows[0]!), line(used.map(() => '---')), ...rows.slice(1).map(line)].join('\n')}\n\n`
  },
})

/** The little of a DOM node the rules read. Main has no DOM types, and Turndown brings its own DOM. */
interface DomNode {
  nodeType: number
  nodeName: string
  textContent: string | null
  childNodes: ArrayLike<DomNode>
  parentNode: DomNode | null
  nextSibling: DomNode | null
  getAttribute(name: string): string | null
}

/**
 * A table cell's text, with its links kept as Markdown links, as the link rule writes them: a
 * story's link on Hacker News is in a cell.
 */
function cellText(node: DomNode): string {
  return Array.from(node.childNodes)
    .map((child) => {
      if (child.nodeType === 3) return (child.textContent ?? '').replace(/\|/g, '\\|')
      if (child.nodeType !== 1) return ''
      const text = cellText(child)
      const href = child.nodeName === 'A' ? child.getAttribute('href') : null
      if (!href || !text.trim() || /^(javascript:|#)/i.test(href)) return text
      return `[${text.trim()}](${linkTarget(href)})`
    })
    .join('')
}

/** Elements named `tag` inside `node`. Turndown's DOM in Node has no querySelectorAll, and its lists can't be spread. */
function within(node: DomNode, tag: string): DomNode[] {
  const found: DomNode[] = []
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType !== 1) continue
    if (child.nodeName === tag) found.push(child)
    found.push(...within(child, tag))
  }
  return found
}

const toMarkdown = (html: string): string => turndown.turndown(html).replace(/\n{3,}/g, '\n\n')

/** Reads a response up to `max` bytes. A file past it is refused; a page is read as far as it got. */
async function readBody(response: Response, max: number, refuseBigger: boolean): Promise<Uint8Array> {
  const reader = response.body?.getReader()
  if (!reader) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (size + value.byteLength > max) {
      await reader.cancel()
      if (refuseBigger) throw new Error(`That file is over ${Math.round(max / 1024 / 1024)} MB, too large to attach.`)
      chunks.push(value.subarray(0, max - size))
      size = max
      break
    }
    chunks.push(value)
    size += value.byteLength
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.byteLength
  }
  return bytes
}

/**
 * The page's character set, if TextDecoder knows it: from its Content-Type, or else from a byte
 * order mark or a `<meta charset>` near the top, where plenty of older and non-English sites only
 * say it. UTF-8 when nothing says.
 */
function charsetOf(contentType: string, bytes: Uint8Array): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8'
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be'
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le'
  // The spec has browsers look in the first 1,024 bytes; some pages put a lot before it.
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096))
  const charset =
    /charset=["']?([\w.:-]+)/i.exec(contentType)?.[1] ?? /<meta[^>]+charset\s*=\s*["']?\s*([\w.:-]+)/i.exec(head)?.[1]
  try {
    return charset ? new TextDecoder(charset).encoding : 'utf-8'
  } catch {
    return 'utf-8'
  }
}

/**
 * A name for a linked file: its last path segment, or the site, with the extension its type has
 * when the name doesn't end in one. A name macOS would run gets `.txt` (core/lib/file-name.ts):
 * a server can send a `run.command` as plain text.
 */
function fileName(url: string, mediaType: string): string {
  let last = new URL(url).pathname.split('/').pop() ?? ''
  try {
    last = decodeURIComponent(last)
  } catch {
    // A stray % that isn't an escape: keep it as it is.
  }
  last = last.replace(/[/\\]/g, '-')
  const extension =
    { 'application/pdf': 'pdf', 'application/json': 'json', 'text/markdown': 'md', 'text/csv': 'csv' }[mediaType] ??
    mediaType.split('/')[1]?.replace('plain', 'txt').replace('jpeg', 'jpg') ??
    'txt'
  const name = /\.\w+$/.test(last) ? last : `${last || siteOf(url)}.${extension}`
  return runs(name) ? `${name}.txt` : name
}
