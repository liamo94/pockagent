/**
 * The review commands (/code-review, /security-review, /init) and who does each
 * (core/ai/review.ts): Claude Code its own, Codex its own code review, and pockagent's prompts the
 * rest.
 */

export type ReviewKind = 'code-review' | 'security-review' | 'init'

export const REVIEW_KINDS: readonly ReviewKind[] = ['code-review', 'security-review', 'init']

export const isReviewKind = (name: string): name is ReviewKind => (REVIEW_KINDS as readonly string[]).includes(name)

/** The harness working in a chat's project, if one does. */
export type WorkingHarness = 'claude-code' | 'codex' | null

/**
 * How a review command goes: `typed`, as you typed it, for the harness to run its own (Claude
 * Code's three; Codex's code review); `prompt`, as pockagent's prompt, which the harness reads the
 * folder for (Codex's security review and /init); `diff`, as pockagent's prompt with the changes
 * attached, for a model that can't read the folder.
 */
export function reviewWay(kind: ReviewKind, harness: WorkingHarness): 'typed' | 'prompt' | 'diff' {
  if (harness === 'claude-code') return 'typed'
  if (harness === 'codex') return kind === 'code-review' ? 'typed' : 'prompt'
  return 'diff'
}
