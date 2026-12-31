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

/** A pull request below the one asked, in a GitHub stack: merged with it, so its head is kept too. */
export interface MergeLayer {
  pr: number
  head: string
  title: string
}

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
  /**
   * The branch it merges into: its base, or for a stack or a chain, the base of the one at the
   * bottom, so the cards of a chain share a line with the rest (15.6c).
   */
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
  /** The checks it waits for that failed: the card offers Fix it (15.7). */
  failed?: string[]
  /**
   * It waits on you, not on GitHub or CI: a failed check, a review, a draft, conflicts, an update,
   * the method to pick. Its chat shows Needs you rather than Waiting. Set with `said`, and cleared
   * by a new `said` that doesn't set it.
   */
  you?: true
  /** A required check listed but not started, since when: it gives up after an hour. */
  missingSince?: number
  /** When it moved on to the chat's own push: a short wait for checks to appear counts from here. */
  headAt?: number
  /**
   * Green but held by GitHub (a rule, or still working it out), since when: after a while it stops
   * holding up the ones behind it.
   */
  heldSince?: number
  /** A layer of a chain asked for along with the one above it (that one's id): cancelled with it. */
  addedFor?: string
  /**
   * In one of GitHub's own stacks: its number and the open pull requests below this one, bottom
   * first. GitHub merges them with it, in one go, once all their checks have passed.
   */
  stack?: { number: number; below: MergeLayer[] }
  /** A plain chain (not a GitHub stack): the pull request below it, which merges first. */
  after?: number
  /** Others ahead of it to merge into the same branch: "2nd to merge, after #571". */
  place?: { position: number; after: number }
  /** A stack's merge, which GitHub does in the background: the job to ask about. */
  job?: string
  /** When that job started: a 404 just after is GitHub catching up. */
  jobAt?: number
  /** Since when GitHub couldn't say how that job is going: after a while it's let go. */
  jobLostSince?: number
  /** A job was let go unanswered: it may still merge, which Cancel says. */
  jobLost?: boolean
  /** The chat pushed twice and GitHub still shows the first, since when (`PUSH_LAG_MS`). */
  lagSince?: number
  /**
   * pockagent updates its branch itself when GitHub says it's behind (15.8b, Liam: yes, the card
   * saying so): asked from a chat whose own worktree has the branch, not a stack or a chain.
   */
  updates?: boolean
  /**
   * A plain chain's top, asked from the chat's own worktree (15.10a): once the one below merges by
   * squash or rebase, pockagent restacks the branch onto the base itself, and from then updates it
   * as `updates` does. The card says so.
   */
  restacks?: boolean
  /**
   * And the chat's agent fixes any conflicts on the way (15.9b): a chat that can (Claude Code or
   * Codex, in its own worktree) was working there when it was asked. The card says so only then.
   */
  fixes?: boolean
  /** How many times it updated the branch itself: it stops trying after a few. */
  updated?: number
  /** The commit it was on before its last update: GitHub showing that a moment longer isn't a push. */
  updatedFrom?: string
  /** Why it stopped updating the branch itself (a conflict, a refusal): the card says so. */
  updateStopped?: string
  finishedAt?: number
}

/** Still going: the card shows it, and the chip has a mark. */
export const mergeActive = (request: MergeRequest): boolean =>
  request.status === 'waiting' || request.status === 'merging' || request.status === 'queued'

/**
 * A merge still going whose chat works in the worktree at `top`: removing it would end the merge
 * ("Its folder went"), so tidy, the sweep and Remove leave it (end-of-phase review of Phase 15).
 */
export const mergeIn = (top: string, requests: MergeRequest[]): MergeRequest | null =>
  requests.find((r) => mergeActive(r) && (r.folder === top || r.folder.startsWith(`${top}/`))) ?? null

/** The pull requests it merges: "#7", or for a stack, "#3 and #4". */
export function mergedPrs(request: Pick<MergeRequest, 'pr' | 'stack'>): string {
  return namesList([...(request.stack?.below ?? []).map((layer) => `#${layer.pr}`), `#${request.pr}`])
}

const ORDINALS = ['1st', '2nd', '3rd']

/** Where it is in the line, when others go first: "2nd to merge, after #571". */
export function placeText(request: Pick<MergeRequest, 'place'>): string | null {
  if (!request.place) return null
  const { position, after } = request.place
  return `${ORDINALS[position - 1] ?? `${position}th`} to merge, after #${after}`
}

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
      return `Merging ${mergedPrs(request)} into ${request.base}…`
    case 'queued':
      return `#${request.pr} is in ${request.base}’s merge queue`
    case 'merged':
      return `Merged ${mergedPrs(request)} into ${request.base}`
    case 'cancelled':
      return `Won’t merge ${mergedPrs(request)}`
    case 'gave-up':
      return `Gave up merging ${mergedPrs(request)}`
    default:
      return `Merges ${mergedPrs(request)} when ${mergeWhen(request)}`
  }
}

/** What a waiting merge waits for: "Check passes", "A and B pass", "its checks pass". */
export function mergeWhen(request: MergeRequest): string {
  const n = request.checks.length
  return n ? `${namesList(request.checks)} ${n === 1 ? 'passes' : 'pass'}` : 'its checks pass'
}
