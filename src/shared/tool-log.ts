import type { AllowedBy, ToolOutcome, ToolRun } from './types'

/**
 * The tool log (9.3): every tool call, our tools and the provider's searches, with what it was
 * given, what it returned, how it ended and who let it run. Kept with its chat in chats.sqlite and
 * erased with it. See docs/concepts/tools.md.
 */

/** The most of a run's output the log keeps, in characters. The whole is in the reply. */
export const TOOL_OUTPUT_KEPT = 4000

/** Who let it run, in a few words (12.24: what happened, rather than who). */
export const ALLOWED_BY: Record<AllowedBy, string> = {
  asked: 'Asked you',
  chat: 'Allowed in this chat',
  everywhere: 'Always allowed',
  'no-ask': 'Never asks',
  provider: 'Ran at the provider',
  edits: 'Edits allowed',
  full: 'Full access',
  reads: 'Only reads',
}

/**
 * Who let it run, with a line for its hover (12.30). One that never got as far as being asked about
 * says so, rather than a bare dash.
 */
export function whoAllowed(run: Pick<ToolRun, 'outcome' | 'allowedBy'>): { label: string; hint: string } {
  if (run.allowedBy) return { label: ALLOWED_BY[run.allowedBy], hint: ALLOWED_HINTS[run.allowedBy] }
  if (run.outcome === 'denied') return { label: 'Asked you', hint: 'You said no on its card' }
  return { label: 'Didn’t ask', hint: 'The reply ended before it was asked about' }
}

const ALLOWED_HINTS: Record<AllowedBy, string> = {
  asked: 'You said yes on its card',
  chat: 'You said yes for the rest of this chat',
  everywhere: 'Allowed everywhere in Settings → Tools, so it doesn’t ask',
  'no-ask': 'This tool runs without asking',
  provider: 'The provider ran it on its side, as part of the reply',
  edits: 'An edit in the chat’s folder, which Edits in Settings → Tools lets go without asking',
  full: 'The chat’s mode is Full access, so nothing asks',
  reads: 'A command that only reads files in the chat’s folder, so it doesn’t ask',
}

/**
 * Why a run stopped (12.24): the reply it was in ended first, by your Stop or a failure. One that
 * was never allowed never ran; one that was may have done part of its work. Null if it didn't stop.
 */
export function stoppedWhy(run: Pick<ToolRun, 'outcome' | 'allowedBy'>): string | null {
  if (run.outcome !== 'stopped') return null
  return run.allowedBy === null
    ? 'The reply ended before it was allowed, so it never ran.'
    : 'The reply ended while it ran, so it may have done only part of its work.'
}

/** How it ended, in a word or two. */
export const OUTCOMES: Record<ToolOutcome, string> = {
  done: 'Ran',
  error: 'Failed',
  denied: 'You said no',
  stopped: 'Stopped',
}

/** What a run did in a few words: its card's line, a search's query, or the tool's name. */
export function runSummary(run: Pick<ToolRun, 'toolName' | 'summary' | 'input' | 'allowedBy'>): string {
  if (run.summary) return run.summary
  if (run.allowedBy === 'provider') {
    const input = run.input as { query?: unknown; queries?: unknown } | null
    const query = Array.isArray(input?.queries) ? input.queries.join(' · ') : input?.query
    return typeof query === 'string' && query ? `Searched: ${query}` : 'Searched the web'
  }
  return run.toolName
}
