import type { ReviewKind } from '@shared/review'
import type { ReviewTarget } from '../folders/review-diff'
import { PROMPTS } from './prompts'

/**
 * The review commands (/code-review, /security-review, /init), done by whoever works in the chat.
 * Claude Code runs its own: the command goes as typed and Claude Code expands it into its prompt.
 * Codex runs its own code review (`review/start`, harness/codex/), a turn in review mode. Where
 * neither has one, pockagent writes the prompt: Codex's security review and /init, which read the
 * folder themselves, and every other model's reviews, which get the changes attached as a file,
 * since they can't run git. A command is a saved prompt someone expands before the model sees it:
 * the harness, or here. See docs/concepts/review-commands.md.
 */

const PROMPT: Record<ReviewKind, string> = {
  'code-review': PROMPTS.codeReview,
  'security-review': PROMPTS.securityReview,
  init: PROMPTS.init,
}

/** What a review looks at, for its prompt: `attached` names the file the diff goes in, if it does. */
export function describeChanges(target: ReviewTarget, attached?: string): string {
  const what =
    target.type === 'uncommitted'
      ? 'the changes not committed yet in this project'
      : `the commits on ${target.branch} since it left ${target.base}`
  return attached ? `${what}, attached as ${attached}` : `${what} (read them with git)`
}

/** The prompt for `kind`, about `changes` (describeChanges), with what you typed after it. */
export function reviewPrompt(kind: ReviewKind, typed: string, changes = ''): string {
  const prompt = PROMPT[kind].replaceAll('{changes}', changes)
  const also = typed.trim()
  return also ? `${prompt}\n\nAlso: ${also}` : prompt
}
