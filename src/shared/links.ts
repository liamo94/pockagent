import type { Element, Root } from 'hast'
import type { Link as MdLink, Nodes as MdNodes, PhrasingContent, Root as MdRoot } from 'mdast'
import { codeLinkIn } from './code-links'

/**
 * Links in replies: where one really goes, and whether to warn before opening it. A model can be
 * talked into writing a link that says one thing and goes somewhere else, by a page or a file it
 * read, so a link whose text, host or user name could mislead asks before it opens.
 */

/**
 * - `web`: http(s), opened in your browser.
 * - `mail`: mailto, opened in your mail app.
 * - `file`: shown in Finder, never opened: opening could run it.
 * - `app`: any other scheme (vscode:, slack:…), handed to macOS after asking.
 * - `blocked`: script and data links, and anything that isn't an address, never opened.
 */
export type LinkKind = 'web' | 'mail' | 'file' | 'app' | 'blocked'

export type LinkCheck = {
  kind: LinkKind
  /** The address as browsers show it: a host in another alphabet as `xn--…`. */
  address: string
  /** Where it goes: the host, the mail address, or the scheme for an app link. */
  destination: string
  /** Why it might mislead, said plainly, or null. */
  warning: string | null
}

const BLOCKED = new Set(['javascript:', 'data:', 'vbscript:', 'blob:'])

export function linkKind(href: string): LinkKind {
  const url = parse(href)
  if (!url || BLOCKED.has(url.protocol)) return 'blocked'
  if (url.protocol === 'http:' || url.protocol === 'https:') return 'web'
  if (url.protocol === 'mailto:') return 'mail'
  if (url.protocol === 'file:') return 'file'
  return 'app'
}

/** Where the link `href`, shown as `text`, goes, and whether that could mislead. */
export function checkLink(href: string, text: string): LinkCheck {
  const kind = linkKind(href)
  const url = parse(href)
  if (!url || kind === 'blocked') return { kind: 'blocked', address: href, destination: '', warning: null }
  if (kind === 'mail') return { kind, address: url.href, ...mailCheck(url, text) }
  if (kind === 'file') return { kind, address: url.href, destination: decode(url.pathname), warning: null }
  if (kind === 'app') {
    const warning = SERVERS.has(url.protocol) ? `It connects your Mac to the server ${url.hostname}.` : null
    return { kind, address: url.href, destination: url.protocol.slice(0, -1), warning }
  }
  return { kind, address: url.href, destination: url.hostname, warning: webWarning(href, url, text) }
}

/**
 * Who a mail link writes to, and whether that's someone other than its text says. Recipients can
 * also hide in `?cc=`, `?bcc=` and `?to=`, which a quick look at the draft can miss.
 */
function mailCheck(url: URL, text: string): Pick<LinkCheck, 'destination' | 'warning'> {
  const param = (name: string): string[] =>
    [...url.searchParams].filter(([key]) => key.toLowerCase() === name).map(([, value]) => value)
  const to = [decode(url.pathname), ...param('to')].filter(Boolean).join(', ')
  const copied = [...param('cc'), ...param('bcc')].join(', ')
  const said = text.trim()
  const warnings = [
    said.includes('@') && !said.includes(' ') && said.toLowerCase() !== to.toLowerCase()
      ? `It says ${said} but writes to ${to}.`
      : null,
    copied ? `It also writes to ${copied}.` : null,
  ].filter(Boolean)
  return { destination: to, warning: warnings.join(' ') || null }
}

/** Schemes that have Finder connect to a server, which can then ask for your password. */
const SERVERS = new Set(['smb:', 'afp:', 'nfs:', 'ftp:', 'ftps:', 'sftp:', 'vnc:'])

function webWarning(href: string, url: URL, text: string): string | null {
  if (url.username || url.password) {
    const before = `${url.username}${url.password ? `:${url.password}` : ''}`
    return `It goes to ${url.hostname}: “${decode(before)}@” before it is only a user name.`
  }
  const host = rawHost(href)
  if (lookAlike(host)) {
    return `Its address mixes in letters from another alphabet that can pass for Latin ones. Browsers show it as ${url.hostname}.`
  }
  if (encoded(host)) {
    return 'Its address is written as xn--…, the form browsers use for letters from other alphabets, so it could hide some that pass for Latin ones.'
  }
  const said = addressIn(text)
  if (said && !sameSite(said, url.hostname)) return `It says ${said} but goes to ${url.hostname}.`
  return null
}

/**
 * The host as written, before URL turns it into `xn--…`. Markdown percent-encodes letters
 * outside ASCII in a link (а becomes %D0%B0), so they're decoded back.
 */
function rawHost(href: string): string {
  return decode(/^[a-z][\w+.-]*:\/\/(?:[^/?#@]*@)?([^/?#:]*)/i.exec(href)?.[1] ?? '')
}

/** Percent-decoded, or as it is when a `%` isn't followed by two hex digits (`%zz`), which would throw. */
function decode(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/**
 * Greek, Cyrillic and Armenian letters in a host under a Latin top-level domain (аpple.com, with
 * a Cyrillic а). A whole name in those alphabets under its own domain (пример.рф) is left alone.
 */
function lookAlike(host: string): boolean {
  const labels = host.split('.')
  const confusable = /[Ͱ-ϿЀ-ԯ԰-֏]/
  return labels.slice(0, -1).some((label) => confusable.test(label)) && !confusable.test(labels.at(-1) ?? '')
}

/**
 * A host written as `xn--…` under a Latin ending: the way browsers write letters from other
 * alphabets, so it could hide the ones `lookAlike` looks for.
 */
function encoded(host: string): boolean {
  const labels = host.toLowerCase().split('.')
  return labels.slice(0, -1).some((label) => label.startsWith('xn--')) && !labels.at(-1)!.startsWith('xn--')
}

/**
 * Domains that link text often ends in. Text only counts as an address with a scheme, a `www.`,
 * or one of these: `README.md` and `main.rs` name files, though .md and .rs are domains too. So
 * do .sh, .pl, .cc and .in, which are left out for that.
 */
const COMMON_TLDS = new Set(
  (
    'com org net edu gov mil int io dev app ai co uk de fr es it nl be ch at se no dk fi ie pt cz ' +
    'eu us ca au nz jp cn kr br mx ru info biz xyz me tv gg ly to so fm site online tech ' +
    'cloud page blog news shop store'
  ).split(' '),
)

/** The host that link text names, if the text is an address (`example.com`, `https://x.y/z`). */
function addressIn(text: string): string | null {
  const said = text.trim()
  if (!said || /\s/.test(said)) return null
  const scheme = /^https?:\/\//i.test(said)
  const url = parse(scheme ? said : `https://${said}`)
  if (!url || !url.hostname.includes('.')) return null
  const tld = url.hostname.split('.').at(-1)!
  return scheme || said.toLowerCase().startsWith('www.') || COMMON_TLDS.has(tld) ? url.hostname : null
}

/** Whether two hosts are the same site: equal, or one under the other (docs.example.com, example.com). */
function sameSite(a: string, b: string): boolean {
  const [x, y] = [a, b].map((host) => host.replace(/^www\./, ''))
  return x === y || x!.endsWith(`.${y}`) || y!.endsWith(`.${x}`)
}

function parse(href: string): URL | null {
  try {
    return new URL(href)
  } catch {
    return null
  }
}

/**
 * A rehype plugin that makes inline code holding only a web address (`https://example.com/`,
 * `www.example.com`) a link, as Markdown never links code (Liam's list). The link then says where
 * it goes and opens like any other in a reply. Inline code that's only a path to code
 * (`src/app.ts:42`, as Claude Code writes it) links to that file, which opens in your editor
 * (shared/code-links.ts). A code block's code is left alone.
 */
export function rehypeCodeLinks() {
  const visit = (node: Root | Element): void => {
    for (const child of node.children) {
      if (child.type !== 'element' || child.tagName === 'pre' || child.tagName === 'a') continue
      const href = child.tagName === 'code' ? (webAddressIn(child) ?? codePathIn(child)) : null
      if (!href) {
        visit(child)
        continue
      }
      // The code becomes a link with a copy of itself inside.
      const code = { ...child }
      Object.assign(child, { tagName: 'a', properties: { href }, children: [code] })
    }
  }
  return (tree: Root): void => visit(tree)
}

/** The path a code element holds when that's all it holds and it names code (codeLinkIn). */
function codePathIn(code: Element): string | null {
  const [only] = code.children
  if (code.children.length !== 1 || only?.type !== 'text') return null
  return codeLinkIn(only.value) ? only.value.trim() : null
}

/** The address a code element holds when that's all it holds, with `https://` before a bare `www.`. */
function webAddressIn(code: Element): string | null {
  const [only] = code.children
  if (code.children.length !== 1 || only?.type !== 'text') return null
  const said = only.value.trim()
  if (/\s/.test(said) || !/^(https?:\/\/|www\.)/i.test(said)) return null
  const href = said.toLowerCase().startsWith('www.') ? `https://${said}` : said
  return linkKind(href) === 'web' ? href : null
}

/**
 * Endings that make a bare name in a message's text a link (`remarkBareDomains`). Narrower than
 * `COMMON_TLDS`, as text says far more than a link's text does: `Safari.app`, `Vue.it`,
 * `this.store` or `pos.xyz` aren't sites, so .app, .it, .me, .to, .so, .at, .be, .page, .store,
 * .xyz and the like are left out.
 */
const PROSE_TLDS = new Set(
  (
    'com org net edu gov io dev ai co uk eu us ca au nz de fr es nl ch se no dk fi ie pt jp kr br ' +
    'mx info tv gg fm ly'
  ).split(' '),
)

/**
 * Names that come before one of those endings in code more often than in a site's name:
 * `java.io`, `std.io`, `self.co`, `config.no`, `Dockerfile.dev`. Only for a name with nothing
 * before it, so `docs.self.co` would still link.
 */
const CODE_NAMES = new Set(
  'java std self this obj item config os sys dockerfile docker-compose app props env'.split(' '),
)

/** Letters and marks of the alphabets that write words next to a domain without a space. */
const LETTER = String.raw`\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{M}\p{N}_`

/**
 * A name like `example.com` or `bbc.co.uk`, with any port, path, query or fragment after it
 * (`gametdb.com/PS3`, `example.com:8080/a?b=1#c`), not inside a longer word (`müller.de` isn't
 * `ller.de`), path, address or mail address. The ending is in small letters (`System.Net` is
 * code) and checked against PROSE_TLDS afterwards. Text in Japanese or Chinese can run straight
 * into one (`サイトはexample.comです`), so those don't count as part of a word.
 */
const BARE_DOMAIN = new RegExp(
  `(?<![${LETTER}@./:~-])((?:[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?\\.)+([a-z]{2,}))` +
    `(?![${LETTER}@-]|\\.[a-zA-Z0-9])((?::\\d{1,5})?(?:[/?#][^\\s<>]*)?)`,
  'gu',
)

/**
 * The link a bare name stands for, or null when it isn't one. One that's only numbers (`1.5.io`)
 * or a name from code (CODE_NAMES) stays text. What follows the name loses what ends a sentence
 * after it, and a `)` it didn't open, as GitHub-flavoured Markdown does with `https://` ones.
 */
function bareLink(host: string, tld: string, rest = ''): { text: string; href: string } | null {
  if (!PROSE_TLDS.has(tld)) return null
  const labels = host.split('.')
  if (!/[a-z]/i.test(labels.slice(0, -1).join(''))) return null
  if (labels.length === 2 && CODE_NAMES.has(labels[0]!.toLowerCase())) return null
  let end = rest.length
  // Counted once, then kept up as the end moves back, as a long run of `)` would be slow otherwise.
  const opened = count(rest, '(')
  let closed = count(rest, ')')
  for (;;) {
    const last = rest[end - 1]
    if (last && `.,;:!?'"*_~]`.includes(last)) end--
    else if (last === ')' && opened < closed) {
      end--
      closed--
    } else break
  }
  const text = host + rest.slice(0, end)
  const href = `https://${text}`
  return linkKind(href) === 'web' ? { text, href } : null
}

const count = (text: string, char: string): number => text.split(char).length - 1

/**
 * A remark plugin, run after remark-gfm, that links a site named without `https://` or `www.` in
 * a message's text (`pricecharting.com`, `gametdb.com/PS3`), which GitHub-flavoured Markdown
 * leaves as text. Models write sites that way when they name them from memory, not wanting to
 * guess a page's full address. Only common endings count (PROSE_TLDS), so `README.md` and
 * `main.rs` stay text. Code, links and maths are left alone. The link opens like any other.
 */
export function remarkBareDomains() {
  const SKIP = new Set(['link', 'linkReference', 'inlineCode', 'code', 'html', 'definition'])
  const visit = (node: MdNodes): void => {
    if (!('children' in node) || SKIP.has(node.type)) return
    const children: MdNodes[] = []
    for (const child of node.children as MdNodes[]) {
      if (child.type === 'text') children.push(...linkBareDomains(child.value))
      else {
        visit(child)
        children.push(child)
      }
    }
    ;(node as { children: MdNodes[] }).children = children
  }
  return (tree: MdRoot): void => visit(tree)
}

/** `text` as text and links, the links where it names a site (`bareLink`). */
function linkBareDomains(text: string): PhrasingContent[] {
  const out: PhrasingContent[] = []
  let from = 0
  for (const match of text.matchAll(BARE_DOMAIN)) {
    const link = bareLink(match[1]!, match[2]!, match[3])
    if (!link) continue
    if (match.index > from) out.push({ type: 'text', value: text.slice(from, match.index) })
    const node: MdLink = { type: 'link', url: link.href, children: [{ type: 'text', value: link.text }] }
    out.push(node)
    from = match.index + link.text.length
  }
  if (from < text.length) out.push({ type: 'text', value: text.slice(from) })
  return out.length ? out : [{ type: 'text', value: text }]
}
