import type { AllowedBy, ToolOutcome, ToolRun } from './types'

/**
 * The tool log (9.3): every tool call, our tools and the provider's searches, with what it was
 * given, what it returned, how it ended and who let it run. Kept with its chat in chats.sqlite and
 * erased with it. See docs/concepts/tools.md.
 */

/** The most of a run's output the log keeps, in characters. The whole is in the reply. */
export const TOOL_OUTPUT_KEPT = 4000

/** Who let it run, in a few words. */
export const ALLOWED_BY: Record<AllowedBy, string> = {
  asked: 'You allowed it',
  chat: 'Allowed in this chat',
  everywhere: 'Allowed everywhere',
  'no-ask': 'Doesn’t ask',
  provider: 'Ran at the provider',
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
