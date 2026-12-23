import { formatTokens } from './format'
import { formatCost } from './usage-display'

/**
 * A project's knowledge folder (14.9): notes, PDFs and documents cut into passages and indexed, so
 * a chat in the project can search them by meaning and by keyword (core/ai/knowledge/). What the
 * window shows of one: what's indexed, and what indexing is doing.
 */
export interface KnowledgeStatus {
  folder: string
  /**
   * `reading`: reading and cutting the files. `asking`: waiting for you to say yes to a provider's
   * cost. `embedding`: turning passages into vectors. `ready`: searchable. `paused`: past a spending
   * limit, stopped, or the model went away partway. `failed`: the folder couldn't be read at all.
   */
  state: 'reading' | 'asking' | 'embedding' | 'ready' | 'paused' | 'failed'
  /** Files indexed, and their passages. */
  files: number
  passages: number
  /** Files that couldn't be read (locked, broken, nothing in them). */
  unread: number
  /** Passages with a vector from the embedding model in use: the ones searched by meaning. */
  embedded: number
  /** The embedding model in use, when there is one: "text-embedding-3-small", and whose it is. */
  model?: string
  provider?: string
  /** It runs on this Mac. */
  local?: boolean
  /** While reading or embedding: how far. */
  done?: number
  total?: number
  /** While asking: what embedding the rest would send and cost. */
  tokens?: number
  cost?: number
  /** Why it's paused or failed, or why it's keyword only: a sentence. */
  why?: string
  /** More files than are indexed: only the first ones are. */
  capped?: boolean
  /** How much space its index takes in embeddings.sqlite, in bytes: passages and their vectors (14.10). */
  size?: number
}

/** A file in a knowledge folder as last read, for Settings' list of what's indexed (14.10). */
export interface KnowledgeFileInfo {
  /** Inside the folder, with `/`. */
  path: string
  /** The file's own size, in bytes. */
  size: number
  passages: number
  /** Passages with a vector from the embedding model in use. */
  embedded: number
  /** Why it couldn't be read: a sentence. */
  problem?: string
}

const count = (n: number, one: string, many = `${one}s`): string =>
  `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/** One line for Settings: what's indexed and how it's searched, or what's happening. */
export function knowledgeLine(status: KnowledgeStatus): string {
  const what = `${count(status.files, 'file')}, ${count(status.passages, 'passage')}`
  switch (status.state) {
    case 'reading':
      return `Reading ${status.done ?? 0} of ${count(status.total ?? 0, 'file')}…`
    case 'embedding':
      return `Embedding ${(status.done ?? 0).toLocaleString('en-US')} of ${count(status.total ?? 0, 'passage')}…`
    case 'asking':
      return `${what}. To search them by meaning, ${status.provider ? `${status.provider}’s ` : ''}${status.model} reads them: ${asking(status)}`
    case 'failed':
      return status.why ?? 'Couldn’t be read.'
    case 'paused':
      return `${what}, ${byMeaning(status)}. ${status.why ?? 'Paused.'}`
    case 'ready': {
      const why = status.why && status.embedded === 0 ? ` ${status.why}` : ''
      const unread = status.unread ? ` ${count(status.unread, 'file')} couldn’t be read.` : ''
      const capped = status.capped ? ' Only the first files are indexed.' : ''
      return `${what}, ${byMeaning(status)}.${why}${unread}${capped}`
    }
  }
}

/** "about 3.6M tokens, about $0.072.": what the question before embedding says. */
const asking = (status: KnowledgeStatus): string =>
  `about ${formatTokens(status.tokens ?? 0)} tokens, ${status.cost ? `about ${formatCost(status.cost)}` : 'free'}.`

/** How the passages are searched: by meaning and keyword, partly, or by keyword only (and why). */
function byMeaning(status: KnowledgeStatus): string {
  if (status.passages > 0 && status.embedded >= status.passages)
    return `searched by meaning and keyword with ${status.model}`
  if (status.embedded > 0)
    return `${count(status.embedded, 'passage')} searched by meaning with ${status.model}, the rest by keyword`
  return 'searched by keyword only'
}
