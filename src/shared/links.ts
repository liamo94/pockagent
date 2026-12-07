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
  if (kind === 'mail') {
    const to = decode(url.pathname)
    const said = text.trim()
    const warning =
      said.includes('@') && !said.includes(' ') && said.toLowerCase() !== to.toLowerCase()
        ? `It says ${said} but writes to ${to}.`
        : null
    return { kind, address: url.href, destination: to, warning }
  }
  if (kind === 'file') return { kind, address: url.href, destination: decode(url.pathname), warning: null }
  if (kind === 'app') return { kind, address: url.href, destination: url.protocol.slice(0, -1), warning: null }
  return { kind, address: url.href, destination: url.hostname, warning: webWarning(href, url, text) }
}

function webWarning(href: string, url: URL, text: string): string | null {
  if (url.username || url.password) {
    const before = `${url.username}${url.password ? `:${url.password}` : ''}`
    return `It goes to ${url.hostname}: “${decode(before)}@” before it is only a user name.`
  }
  if (lookAlike(rawHost(href))) {
    return `Its address mixes in letters from another alphabet that can pass for Latin ones. Browsers show it as ${url.hostname}.`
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
 * Domains that link text often ends in. Text only counts as an address with a scheme, a `www.`,
 * or one of these: `README.md` and `main.rs` name files, though .md and .rs are domains too.
 */
const COMMON_TLDS = new Set(
  (
    'com org net edu gov mil int io dev app ai co uk de fr es it nl be ch at se no dk fi ie pt pl cz ' +
    'eu us ca au nz jp cn kr in br mx ru info biz xyz me tv cc gg ly to so sh fm site online tech ' +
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
