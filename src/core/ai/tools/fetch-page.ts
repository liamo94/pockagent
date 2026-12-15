import { z } from 'zod'
import { isLocalAddress, LOCAL_ONLY } from '@shared/local-only'
import { isWebUrl, siteOf } from '@shared/pages'
import { fenced } from '../context/build-context'
import { readPdf } from '../context/pdf'
import { fetchLink, type FetchedLink, type RenderPage } from '../context/web-page'
import { defineTool } from './tool'

/**
 * Fetching a page (9.4): pockagent's own tool, run on this Mac, unlike the provider's web search,
 * which runs on its side. It reads a link the way attaching one does (web-page.ts): the article as
 * Markdown, a PDF's text, or a text file. A long one comes in parts the model asks for one at a
 * time, so one page can't fill the chat. It asks first, per site, since a page could steer the
 * model into a URL that leaks the chat, and what it returns is outside text (9.19).
 * See docs/concepts/tools.md.
 */

/** About 10,000 tokens: what one call returns. The model asks for the next part to read on. */
export const PART_CHARS = 40_000

/** Pages read lately, by link, so asking for part 2 doesn't fetch the page again. */
const KEEP = 8
const MINUTES = 10

export function fetchPage(deps: {
  /** Whether local-only mode is on (7.6): then only pages on your own network. */
  localOnly: () => boolean
  /**
   * Fetches a link, following redirects only within its site; the reader's, in tests a fake.
   * `signal` is Stop.
   */
  fetch?: (url: string, signal: AbortSignal) => Promise<FetchedLink>
  /** Loads a thin page again with its JavaScript run, staying on its site (9.20). */
  render?: RenderPage
  now?: () => number
}) {
  const recent = new Map<string, { at: number } & Read>()
  const now = deps.now ?? Date.now
  const fetch =
    deps.fetch ?? ((url, signal) => fetchLink(url, globalThis.fetch, { signal, sameSite: true, render: deps.render }))
  const read = async (url: string, signal: AbortSignal): Promise<Read> => {
    const known = recent.get(url)
    if (known && now() - known.at < MINUTES * 60_000) return known
    const fetched = await fetch(url, signal)
    const page = await asText(fetched, url)
    recent.set(url, { at: now(), ...page })
    if (recent.size > KEEP) recent.delete(recent.keys().next().value!)
    return page
  }

  return defineTool({
    name: 'fetch_page',
    forPeople: {
      title: 'Read web pages',
      about: 'A model reads a link you give it, or one from a search, and the page’s text comes back',
    },
    description:
      'Reads a web page (or a PDF or text file at a link) and returns its main text as Markdown. ' +
      `Long ones come in parts of about ${PART_CHARS.toLocaleString('en-US')} characters: ask for the next part ` +
      'to read on. Use it to read a link the user gives, or one from search results, when you need what it says.',
    inputSchema: z.object({
      url: z.string().describe('The full link, starting with https:// or http://.'),
      part: z.number().int().min(1).optional().describe('Which part of a long page to read, from 1. Leave out for 1.'),
    }),
    needsApproval: true,
    readsOutside: true,
    describe: ({ url, part }: { url: string; part?: number }) =>
      `Read ${shortLink(url)}${part && part > 1 ? `, part ${part}` : ''}`,
    // Allowing one site in a chat doesn't allow them all. Something that isn't a web link has no
    // site to allow, so it fails before asking: "Allow in this chat" would otherwise allow every site.
    scope: ({ url }: { url: string }) => {
      if (!isWebUrl(url)) throw new Error('Only full http and https links can be read.')
      return siteOf(url)
    },
    execute: async ({ url, part = 1 }: { url: string; part?: number }, { signal }) => {
      if (!isWebUrl(url)) throw new Error('Only full http and https links can be read.')
      if (deps.localOnly() && !isLocalAddress(url)) {
        throw new Error(`${LOCAL_ONLY}, so pages on the internet can't be read.`)
      }
      const { title, text, note } = await read(url, signal)
      const parts = Math.max(1, Math.ceil(text.length / PART_CHARS))
      if (part > parts) throw new Error(`It has ${parts} ${parts === 1 ? 'part' : 'parts'}; there's no part ${part}.`)
      const body = text.slice((part - 1) * PART_CHARS, part * PART_CHARS)
      const more =
        part < parts
          ? `\n[Part ${part} of ${parts}. Ask for part ${part + 1} to read on.]`
          : parts > 1
            ? `\n[Part ${part} of ${parts}, the last.]`
            : ''
      const attr = (value: string): string => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
      return `<page url="${attr(url)}" title="${attr(title)}">\n${fenced(body)}\n</page>${more}${note ? `\n[${note}]` : ''}`
    },
  })
}

/** A fetched link as text: a page's article, a PDF's text, or a text file. Throws for anything else. */
/** A link as text, with pockagent's own note on it, said outside the page's tag. */
interface Read {
  title: string
  text: string
  note?: string
}

async function asText(fetched: FetchedLink, url: string): Promise<Read> {
  if (fetched.kind === 'page') {
    const { title, thin, ranScripts } = fetched.info
    // So a nearly empty page isn't taken for what the page says (9.20).
    const note = !thin
      ? undefined
      : ranScripts
        ? 'Hardly any text came back, even with the page’s JavaScript run: it may need signing in.'
        : 'Hardly any text came back: the page probably builds itself with JavaScript, which wasn’t run.'
    return { title, text: fetched.text, ...(note ? { note } : {}) }
  }
  if (fetched.mediaType === 'application/pdf') {
    const pdf = await readPdf(fetched.name, fetched.data)
    if (!pdf.text) throw new Error(`${fetched.name} has no text to read: it may be a scan.`)
    return { title: fetched.name, text: pdf.text }
  }
  if (fetched.mediaType.startsWith('text/') || fetched.mediaType === 'application/json') {
    return { title: fetched.name, text: new TextDecoder().decode(fetched.data) }
  }
  throw new Error(`${siteOf(url)} sent an image, which this tool can't read. The user can attach it instead.`)
}

/** "example.com/docs/intro" without the scheme, and cut short past 60 characters. */
const shortLink = (url: string): string => {
  const bare = url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')
  return bare.length > 60 ? `${bare.slice(0, 59)}…` : bare
}
