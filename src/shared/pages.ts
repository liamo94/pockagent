import type { PageInfo } from './types'

/**
 * Pages from links: a web page fetched when you attach it and kept as Markdown, the article without
 * the menus and ads round it (core/ai/context/web-page.ts). See docs/concepts/context.md.
 */

/** About 50K tokens. Past it, the rest of the page is left out, and the text says so. */
export const MAX_PAGE_CHARS = 200_000

/** Fewer words than this, and the page probably fills itself in with JavaScript, which isn't run. */
export const THIN_PAGE_WORDS = 50

/** Whether some text is a link pockagent can fetch: http or https, and nothing else. */
export function isWebUrl(text: string): boolean {
  if (!/^https?:\/\/\S+$/i.test(text)) return false
  try {
    return !!new URL(text).hostname
  } catch {
    return false
  }
}

/**
 * The link in what you typed for ⌘K → Attach page…, or null: a web link as it is, or one written
 * without https:// ("example.com/post"), which gets it.
 */
export function typedUrl(text: string): string | null {
  const typed = text.trim()
  if (isWebUrl(typed)) return typed
  // A host with a dot in it (in any script: "bücher.de"), then maybe a port and a path. No scheme
  // of its own, so not "mailto:".
  if (!/^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+(:\d+)?([/?#]\S*)?$/u.test(typed)) return null
  return isWebUrl(`https://${typed}`) ? `https://${typed}` : null
}

/** The site, without www: "example.com". */
export const siteOf = (url: string): string => new URL(url).hostname.replace(/^www\./, '')

/** A short description for a chip: "example.com · 1,200 words". */
export const pageSummary = (info: PageInfo): string =>
  `${siteOf(info.url)} · ${info.words.toLocaleString('en-US')} ${info.words === 1 ? 'word' : 'words'}`
