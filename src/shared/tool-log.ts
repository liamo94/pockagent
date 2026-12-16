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
