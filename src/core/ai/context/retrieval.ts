import { namedTranscript } from '@shared/audio'
import { formatTokens } from '@shared/format'
import { noPdfText } from '@shared/pdf'
import { estimateTextTokens } from '@shared/token-estimate'
import type { AttachmentMeta } from '@shared/types'

/**
 * Retrieval (9.18): a long document isn't sent whole. It's cut into passages of a few hundred
 * tokens, indexed for keyword search (BM25, the ranking classic search engines use), and the model
 * gets its outline instead. A model with tools searches it and reads passages as it needs them
 * (tools/documents.ts); one without gets the passages that best match each of your messages,
 * picked here before the request. Nothing leaves the Mac to search. See docs/concepts/retrieval.md.
 */

/** About 400 tokens: big enough to hold a point, small enough that a few fit in a reply's room. */
const PASSAGE_CHARS = 1600
/** A passage ends at the first paragraph break past this. */
const PASSAGE_MIN_CHARS = 1000

export interface Passage {
  /** From 1, as the model asks for it. */
  number: number
  /** The PDF page it starts on, where the text has `[Page N]` markers. */
  page?: number
  /** The heading it's under, where the text has Markdown headings. */
  section?: string
  text: string
}

/** A document's text, as it would go whole: what buildContext sends for each kind. */
export function documentText(
  a: Pick<AttachmentMeta, 'kind' | 'name' | 'audio'>,
  stored: { data: Uint8Array; text?: string | null },
): string {
  if (a.kind === 'pdf') return stored.text || noPdfText(a.name)
  if (a.kind === 'document') return stored.text || `[${a.name} has no text]`
  if (a.kind === 'audio') return namedTranscript(stored.text ?? '', a.audio?.names) || `[${a.name} has no speech in it]`
  return new TextDecoder().decode(stored.data)
}

const PAGE_MARK = /^\[Page (\d+)[^\]]*\]$/
const HEADING = /^#{1,6}\s+(.+)$/

/**
 * The text cut into passages at paragraph breaks, each about PASSAGE_CHARS long; a paragraph longer
 * than that is cut at spaces. Each knows the page it starts on and the heading it's under.
 */
export function passagesOf(text: string): Passage[] {
  const passages: Passage[] = []
  let page: number | undefined
  let section: string | undefined
  let current: string[] = []
  let length = 0
  let starts: { page?: number; section?: string } = {}
  const flush = (): void => {
    const body = current.join('\n\n').trim()
    if (body) passages.push({ number: passages.length + 1, ...starts, text: body })
    current = []
    length = 0
  }
  for (const paragraph of text.split(/\n{2,}/)) {
    const first = paragraph.trim().split('\n')[0] ?? ''
    const marked = PAGE_MARK.exec(first)
    if (marked) page = Number(marked[1])
    const heading = HEADING.exec(first)
    // A new heading starts a passage, so a passage is about one thing where it can be.
    if (heading && length >= PASSAGE_MIN_CHARS / 2) flush()
    if (heading) section = heading[1]!.trim()
    for (const piece of pieces(paragraph)) {
      if (length === 0) starts = { ...(page !== undefined && { page }), ...(section && { section }) }
      current.push(piece)
      length += piece.length
      if (length >= PASSAGE_MIN_CHARS) flush()
    }
  }
  flush()
  return passages
}

/** A paragraph in pieces no longer than PASSAGE_CHARS, cut at spaces. */
function pieces(paragraph: string): string[] {
  if (paragraph.length <= PASSAGE_CHARS) return [paragraph]
  const out: string[] = []
  let rest = paragraph
  while (rest.length > PASSAGE_CHARS) {
    const cut = rest.lastIndexOf(' ', PASSAGE_CHARS)
    const at = cut > PASSAGE_CHARS / 2 ? cut : PASSAGE_CHARS
    out.push(rest.slice(0, at))
    rest = rest.slice(at).trimStart()
  }
  if (rest) out.push(rest)
  return out
}

/**
 * Words as the index sees them: lower case, accents off ("café" is "cafe"), and a crude stemmer
 * that makes plurals singular, so "invoices" finds "invoice". Real search engines do more (synonyms,
 * spelling); the model can try other words when one finds nothing.
 */
export function words(text: string): string[] {
  const found =
    text
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  return found.map(stem)
}

function stem(word: string): string {
  if (word.length <= 3 || /\d/.test(word)) return word
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`
  if (/(ss|us|is)$/.test(word)) return word
  if (/(ch|sh|x|z|ss)es$/.test(word)) return word.slice(0, -2)
  if (word.endsWith('s')) return word.slice(0, -1)
  return word
}

/** BM25's usual settings: how fast a word's repeats stop counting, and how much a long passage is held against it. */
const K1 = 1.2
const B = 0.75

/**
 * A document's passages, indexed for keyword search with BM25. A passage scores for each of the
 * query's words it has: more for a word few passages have (a rare word says more), more for using it
 * often (but less each time), and less for being long.
 */
export class SearchIndex<P extends Passage = Passage> {
  readonly passages: P[]
  private readonly counts: Map<string, number>[]
  private readonly lengths: number[]
  private readonly average: number
  /** How many passages have each word. */
  private readonly has = new Map<string, number>()

  /**
   * A document's text, cut into passages here, or passages already cut (a knowledge folder's, from
   * many files, 14.9), with `wordsOf` saying what's searched in each: its text unless told.
   */
  constructor(text: string | P[], wordsOf: (p: P) => string = (p) => p.text) {
    this.passages = typeof text === 'string' ? (passagesOf(text) as P[]) : text
    this.counts = this.passages.map((p) => {
      const counts = new Map<string, number>()
      for (const word of words(wordsOf(p))) counts.set(word, (counts.get(word) ?? 0) + 1)
      return counts
    })
    this.lengths = this.counts.map((counts) => [...counts.values()].reduce((a, b) => a + b, 0))
    this.average = this.lengths.reduce((a, b) => a + b, 0) / Math.max(1, this.lengths.length)
    for (const counts of this.counts)
      for (const word of counts.keys()) this.has.set(word, (this.has.get(word) ?? 0) + 1)
  }

  /** The `top` passages that best match `query`, best first; none when no word matches. */
  search(query: string, top: number): { passage: P; score: number }[] {
    const asked = [...new Set(words(query))]
    const n = this.passages.length
    const scored = this.passages.map((passage, i) => {
      let score = 0
      for (const word of asked) {
        const tf = this.counts[i]!.get(word)
        if (!tf) continue
        const df = this.has.get(word)!
        const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5))
        score += (idf * tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * this.lengths[i]!) / (this.average || 1)))
      }
      return { passage, score }
    })
    return scored
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, top)
  }
}

/** Indexes of documents read lately, by attachment, so each request doesn't index them again. */
const indexes = new Map<string, SearchIndex>()
const KEEP = 8

/** The index of an attachment's text, made once while it's in use. */
export function indexOf(id: string, text: string): SearchIndex {
  const key = `${id}:${text.length}`
  const known = indexes.get(key)
  if (known) {
    // The most recently used last, so the oldest goes first.
    indexes.delete(key)
    indexes.set(key, known)
    return known
  }
  const index = new SearchIndex(text)
  indexes.set(key, index)
  if (indexes.size > KEEP) indexes.delete(indexes.keys().next().value!)
  return index
}

/** "Passage 12 · page 4 · Revenue": where a passage is, for the model to cite and read around. */
export const passageLabel = (p: Passage): string =>
  [`Passage ${p.number}`, p.page !== undefined && `page ${p.page}`, p.section].filter(Boolean).join(' · ')

/** The most headings an outline lists. */
const OUTLINE_HEADINGS = 60

/**
 * What goes in a long document's place: its headings with the passage each starts in, and its
 * first passage, so the model knows what it is and what to search for.
 */
export function outlineOf(index: SearchIndex): string {
  const headings: string[] = []
  let last: string | undefined
  for (const p of index.passages) {
    if (p.section && p.section !== last) headings.push(`- ${p.section} (passage ${p.number})`)
    last = p.section
  }
  const shown =
    headings.length > OUTLINE_HEADINGS
      ? [...headings.slice(0, OUTLINE_HEADINGS), `- …and ${headings.length - OUTLINE_HEADINGS} more headings`]
      : headings
  const start = index.passages[0]
  return [
    shown.length > 0 ? `Contents:\n${shown.join('\n')}` : '',
    start ? `Start (${passageLabel(start)}):\n${start.text}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** pockagent's note after a long document's outline, outside its tag: what it is and how to read it. */
export function searchedNote(name: string, index: SearchIndex, text: string, withTools: boolean): string {
  const pages = index.passages.at(-1)?.page
  const size = `about ${formatTokens(estimateTextTokens(text))} tokens${pages ? `, ${pages} pages` : ''}, in ${index.passages.length} passages`
  return withTools
    ? `[${name} is too long to send whole (${size}), so above are its contents and start. Use search_document to find passages in it and read_document to read them; cite pages where it has them.]`
    : `[${name} is too long to send whole (${size}), so above are its contents and start. The passages that best match each message are sent with it; say when they don't hold the answer.]`
}
