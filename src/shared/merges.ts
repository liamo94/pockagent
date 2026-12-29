/**
 * Merge when green (15.6): a chat asks pockagent to merge its pull request once the checks that
 * count have passed. pockagent's own watcher does it (core/folders/merge-watch.ts), not GitHub's
 * auto-merge: it acts on required checks only, merges the commit that went green and nothing newer,
 * and picks up after a restart, from state.json.
 */

/** GitHub's three ways to merge, as its REST API names them. */
export type MergeMethod = 'merge' | 'squash' | 'rebase'

export const MERGE_METHOD_NAMES: Record<MergeMethod, string> = {
  merge: 'Merge commit',
  squash: 'Squash and merge',
  rebase: 'Rebase and merge',
}

/**
 * Where a merge is: `waiting` for checks, a review, a method or an update; `merging` while GitHub is
 * asked; `queued` in the repo's merge queue, which merges it later; then one of the three ends.
 */
export type MergeStatus = 'waiting' | 'merging' | 'queued' | 'merged' | 'cancelled' | 'gave-up'

/** A merge asked for, kept in state.json until a while after it ends. */
export interface MergeRequest {
  id: string
  chatId: string
  /** Where `gh` and git are run: the chat's files folder when it was asked. */
  folder: string
  /** `owner/name` on GitHub. */
  repo: string
  pr: number
  title: string
  url: string
  /** The branch it merges into. */
  base: string
  /**
   * The commit it merges: the pull request's head when it was asked, moved on only by a push from
   * the chat's own folder. A push from anyone else cancels it.
   */
  head: string
  askedAt: number
  status: MergeStatus
  /** What it's waiting on, or how it ended, in a sentence. */
  said: string
  /** The checks it waits for, by name: the required ones, or every one that started when none is. */
  checks: string[]
  /** Several methods allowed and none chosen for the repo yet: the card asks, GitHub's last first. */
  askMethod?: { allowed: MergeMethod[]; preferred: MergeMethod | null }
  /** A required check listed but not started, since when: it gives up after an hour. */
  missingSince?: number
  finishedAt?: number
}

/** Still going: the card shows it, and the chip has a mark. */
export const mergeActive = (request: MergeRequest): boolean =>
  request.status === 'waiting' || request.status === 'merging' || request.status === 'queued'

/** "Check (Linux) and Changelog", "A, B and C". */
export function namesList(names: string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/**
 * The card's first line: "Merges #563 when Checks (Linux) and Changelog pass", or with no checks
 * to name, "when its checks pass".
 */
export function mergeHeadline(request: MergeRequest): string {
  switch (request.status) {
    case 'merging':
      return `Merging #${request.pr} into ${request.base}…`
    case 'queued':
      return `#${request.pr} is in ${request.base}’s merge queue`
    case 'merged':
      return `Merged #${request.pr} into ${request.base}`
    case 'cancelled':
      return `Won’t merge #${request.pr}`
    case 'gave-up':
      return `Gave up merging #${request.pr}`
    default:
      return `Merges #${request.pr} when ${mergeWhen(request)}`
  }
}

/** What a waiting merge waits for: "Check passes", "A and B pass", "its checks pass". */
export function mergeWhen(request: MergeRequest): string {
  const n = request.checks.length
  return n ? `${namesList(request.checks)} ${n === 1 ? 'passes' : 'pass'}` : 'its checks pass'
}
