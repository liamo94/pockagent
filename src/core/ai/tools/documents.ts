import { z } from 'zod'
import { fenced } from '../context/build-context'
import { passageLabel, type Passage, type SearchIndex } from '../context/retrieval'
import { defineTool, type Tool } from './tool'

/**
 * Reading a long document a piece at a time (9.18), as Claude Code reads a big file: a document too
 * long to send whole goes as its outline (core/ai/context/retrieval.ts), and the model searches it
 * with `search_document` and reads passages with `read_document`. They read only what's attached
 * to the chat, on this Mac, so they don't ask. See docs/concepts/retrieval.md.
 */

/** How many passages a search returns: about 3,000 tokens. */
const FOUND = 8
/** The most passages one read returns: about 8,000 tokens. */
const MOST_READ = 20

/** A document attached to the chat, by its name, with its passages indexed. */
export interface ChatDocument {
  name: string
  index: SearchIndex
}

export function documentTools(deps: {
  /** The chat's documents whose text can be read, newest last. */
  documents: () => Promise<ChatDocument[]>
}): Tool[] {
  /** The one called `name`, or the only one; else why not, naming those there are. */
  const find = async (name: string | undefined): Promise<ChatDocument> => {
    const all = await deps.documents()
    if (all.length === 0) throw new Error('There are no documents in this chat to read.')
    const named = name?.trim().toLowerCase()
    const found = named
      ? (all.findLast((d) => d.name.toLowerCase() === named) ??
        all.findLast((d) => d.name.toLowerCase().includes(named)))
      : all.length === 1
        ? all[0]
        : undefined
    if (found) return found
    const names = all.map((d) => `“${d.name}”`).join(', ')
    throw new Error(
      name ? `There’s no document called “${name}”. There are: ${names}.` : `Say which document: ${names}.`,
    )
  }
  const block = (name: string, passages: Passage[]): string => {
    const body = passages.map((p) => `[${passageLabel(p)}]\n${p.text}`).join('\n\n')
    const numbers = passages.map((p) => p.number)
    const which =
      numbers.length > 1 && numbers.at(-1)! - numbers[0]! === numbers.length - 1
        ? `${numbers[0]}-${numbers.at(-1)}`
        : numbers.join(', ')
    return `<file name="${name.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" passages="${which}">\n${fenced(body)}\n</file>`
  }
  const documentField = z
    .string()
    .optional()
    .describe('The document’s name as attached, like "report.pdf". Can be left out when the chat has only one.')

  return [
    defineTool({
      name: 'search_document',
      description:
        'Searches a long document attached to the chat for passages with the words in the query (keyword search, ' +
        `not meaning), and returns the ${FOUND} best, each with its passage number and page. Search with the words ` +
        'the document would use; try other words, or the singular, when nothing comes back. Read around a passage ' +
        'with read_document.',
      inputSchema: z.object({
        document: documentField,
        query: z.string().describe('Words to look for, like "termination notice period".'),
      }),
      needsApproval: false,
      describe: ({ document, query }: { document?: string; query: string }) =>
        `Search ${document ? `${document} ` : ''}for “${query.trim()}”`,
      execute: async ({ document, query }: { document?: string; query: string }) => {
        const doc = await find(document)
        const found = doc.index.search(query, FOUND)
        if (found.length === 0) return `No passage in “${doc.name}” has any of those words. Try others.`
        return block(
          doc.name,
          found.map((f) => f.passage),
        )
      },
    }),
    defineTool({
      name: 'read_document',
      description:
        'Reads passages of a long document attached to the chat, in order, by number (as its outline and ' +
        `search_document give them), up to ${MOST_READ} at a time. Use it to read around a passage search found, ` +
        'or to read a section from its outline.',
      inputSchema: z.object({
        document: documentField,
        from: z.number().int().min(1).describe('The first passage to read.'),
        to: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe(`The last passage to read; leave out for just one. At most ${MOST_READ} after "from".`),
      }),
      needsApproval: false,
      describe: ({ document, from, to }: { document?: string; from: number; to?: number }) =>
        `Read ${document ? `${document}, ` : ''}${to && to > from ? `passages ${from}–${to}` : `passage ${from}`}`,
      execute: async ({ document, from, to }: { document?: string; from: number; to?: number }) => {
        const doc = await find(document)
        const count = doc.index.passages.length
        if (from > count) throw new Error(`“${doc.name}” has ${count} passages; there’s no passage ${from}.`)
        const last = Math.min(count, Math.max(from, to ?? from), from + MOST_READ - 1)
        const more = (to ?? from) > last ? `\n[Read up to passage ${last}; ask for ${last + 1} onwards to go on.]` : ''
        return block(doc.name, doc.index.passages.slice(from - 1, last)) + more
      },
    }),
  ]
}
