import { z } from 'zod'
import { fenced } from '../context/build-context'
import { passageLabel } from '../context/retrieval'
import type { KnowledgeFound, KnowledgePassage } from '../knowledge/knowledge-index'
import { defineTool, type Tool } from './tool'

/**
 * Searching a project's knowledge folder (14.9): `search_knowledge` finds the passages closest to a
 * question by meaning and by keyword (knowledge/hybrid-search.ts), and `read_knowledge` reads a
 * file's passages in order around one. They read the folder's index on this Mac, so they don't ask;
 * a file in it can hold anything, a downloaded PDF's instructions included, so it's outside text
 * (9.19). See docs/concepts/retrieval.md.
 */

/** How many passages a search returns: about 3,000 tokens, as search_document's (9.18). */
const FOUND = 8
/** The most passages one read returns: about 8,000 tokens. */
const MOST_READ = 20

export const SEARCH_KNOWLEDGE_TOOL = 'search_knowledge'

export function knowledgeTools(deps: {
  /** The project's name, for the descriptions. */
  project: string
  search: (query: string, top: number, chatId?: string) => Promise<KnowledgeFound>
  /** The folder's files that have passages, and one file's passages in order. */
  files: () => Promise<string[]>
  passages: (path: string) => Promise<KnowledgePassage[]>
}): Tool[] {
  const attribute = (s: string): string => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  /** Passages of one file together, in the order given, as `<file>` blocks to cite from. */
  const blocks = (passages: KnowledgePassage[]): string => {
    const byFile = new Map<string, KnowledgePassage[]>()
    for (const p of passages) byFile.set(p.path, [...(byFile.get(p.path) ?? []), p])
    return [...byFile]
      .map(([path, found]) => {
        const body = found.map((p) => `[${passageLabel(p)}]\n${p.text}`).join('\n\n')
        return `<file name="${attribute(path)}" passages="${found.map((p) => p.number).join(', ')}">\n${fenced(body)}\n</file>`
      })
      .join('\n')
  }
  /** The file called `file`: its path, or the only one whose path ends with it. */
  const find = async (file: string): Promise<string> => {
    const all = await deps.files()
    const asked = file.trim().replace(/^\.?\//, '')
    if (all.includes(asked)) return asked
    const lower = asked.toLowerCase()
    const ending = all.filter((path) => path.toLowerCase() === lower || path.toLowerCase().endsWith(`/${lower}`))
    if (ending.length === 1) return ending[0]!
    if (ending.length > 1) throw new Error(`Several files are called “${file}”: ${ending.join(', ')}. Say which.`)
    throw new Error(`There’s no file “${file}” in ${deps.project}’s knowledge folder. Search for it first.`)
  }

  return [
    defineTool({
      name: SEARCH_KNOWLEDGE_TOOL,
      description:
        `Searches the notes, PDFs and documents in the knowledge folder of the project "${deps.project}" for ` +
        `passages about the query, by meaning and by keyword, and returns the ${FOUND} best with each file's path, ` +
        'passage number and page. Ask in words, as a question or the words the files would use. Use it before ' +
        'answering anything the files might cover, name the files you used, and say when they don’t cover it. ' +
        'Read around a passage with read_knowledge.',
      forPeople: { title: 'Search knowledge', about: 'Searches the project’s knowledge folder' },
      inputSchema: z.object({
        query: z.string().describe('What to look for, like "how much notice do I have to give".'),
      }),
      needsApproval: false,
      readsOutside: true,
      describe: ({ query }: { query: string }) => `Search ${deps.project}’s knowledge for “${query.trim()}”`,
      execute: async ({ query }: { query: string }, context) => {
        const found = await deps.search(query, FOUND, context.reply?.chatId)
        const how = found.keywordOnly ? `[Searched by keyword only. ${found.keywordOnly}]\n` : ''
        if (found.passages.length === 0) {
          return `${how}Nothing in ${deps.project}’s knowledge folder matches. Try other words, or say the files don’t cover it.`
        }
        return how + blocks(found.passages)
      },
    }),
    defineTool({
      name: 'read_knowledge',
      description:
        `Reads passages of a file in the knowledge folder of the project "${deps.project}", in order, by number ` +
        `(as search_knowledge gives them), up to ${MOST_READ} at a time. Use it to read around a passage a search ` +
        'found, or a whole short file.',
      forPeople: { title: 'Read knowledge', about: 'Reads a file in the project’s knowledge folder' },
      inputSchema: z.object({
        file: z.string().describe('The file’s path in the folder, as search_knowledge gave it.'),
        from: z.number().int().min(1).optional().describe('The first passage to read; 1 if left out.'),
        to: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe(`The last passage to read; leave out for just one. At most ${MOST_READ} after "from".`),
      }),
      needsApproval: false,
      readsOutside: true,
      describe: ({ file, from = 1, to }: { file: string; from?: number; to?: number }) =>
        `Read ${file}, ${to && to > from ? `passages ${from}–${to}` : `passage ${from}`}`,
      execute: async ({ file, from = 1, to }: { file: string; from?: number; to?: number }) => {
        const path = await find(file)
        const passages = await deps.passages(path)
        if (from > passages.length)
          throw new Error(`“${path}” has ${passages.length} passages; there’s no passage ${from}.`)
        const last = Math.min(passages.length, Math.max(from, to ?? from), from + MOST_READ - 1)
        const more =
          last < passages.length
            ? `\n[Read to passage ${last} of ${passages.length}; ask for ${last + 1} onwards to go on.]`
            : ''
        return blocks(passages.slice(from - 1, last)) + more
      },
    }),
  ]
}
