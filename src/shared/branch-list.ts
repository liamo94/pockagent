import type { PullRequestInfo } from './github'
import type { GhProblem } from './settled'
import type { WorktreeMaker } from './worktree-list'

/**
 * Every branch in one place (15.4b): what Switch branch… and Branches… show beside each branch,
 * from core/folders/branch-list.ts. The list itself (BranchRef) comes first, fast, from git; these
 * follow, as they need a `gh` call and a few git ones per branch.
 */

export interface BranchDetails {
  /** As BranchRef names it: `feature`, or `origin/feature` for one only on a remote. */
  name: string
  remote: boolean
  /** Its tip, in full, so deleting it can tell it hasn't moved since it was shown. */
  tip: string
  /** Who made it, from its worktree's folder or its name's prefix (`t3/`), when that says. */
  maker: WorktreeMaker | null
  /** Where it's checked out, if anywhere. */
  worktree: string | null
  commit: { hash: string; subject: string; at: number }
  /** Ahead and behind the default branch, when there's one to count from. */
  ahead: number | null
  behind: number | null
  /** Its latest pull request: the open one if it has one, else the newest. */
  pr: { number: number; state: PullRequestInfo['state']; url: string } | null
  /** 15.2's merged: by a pull request GitHub merged, or by its commits being in the default branch. */
  merged: { pr: number } | 'in-base' | null
  /**
   * Commits on no remote branch and no other local branch: what deleting it would lose. 0 for a
   * merged one; null when git couldn't say.
   */
  only: number | null
  /** Its copy on the remote (`origin/feature`), if it has one. */
  onRemote: string | null
  /** The default branch, local or on the remote: never deleted from here. */
  trunk: boolean
  /** Open pull requests into it, which GitHub would close if it went from there. */
  under: number[]
}

export interface BranchDetailsList {
  details: BranchDetails[]
  /** Why GitHub wasn't asked or didn't answer, so merged is git's word alone. */
  github: GhProblem | null
  /**
   * The repo's pull requests were cut short (only the newest are listed), so a branch with none
   * listed may have an older one: picking it asks GitHub about it alone (`branchDetail`).
   */
  cut: boolean
}

/** A branch's state in a few words, for its row: "merged #518", "#571 open", "2 commits only here". */
export function branchState(d: BranchDetails): string {
  if (d.trunk) return 'default branch'
  if (d.merged) return typeof d.merged === 'object' ? `merged #${d.merged.pr}` : 'merged'
  if (d.pr?.state === 'OPEN') return `#${d.pr.number} open`
  if (d.only) return `${d.only} commit${d.only === 1 ? '' : 's'} only here`
  if (d.pr?.state === 'CLOSED') return `#${d.pr.number} closed`
  return ''
}

/** "↑2 ↓5", or '' when level with the default branch. */
export function aheadBehindDefault(d: Pick<BranchDetails, 'ahead' | 'behind'>): string {
  return [d.ahead ? `↑${d.ahead}` : '', d.behind ? `↓${d.behind}` : ''].filter(Boolean).join(' ')
}

/**
 * Whether Delete branch can go ahead without asking, and if not why: a branch checked out, the
 * default one, or one with commits nothing else has, which shows them first.
 */
export type DeleteVerdict =
  { kind: 'no'; why: string } | { kind: 'safe'; why: string } | { kind: 'loses'; commits: number }

export function deleteVerdict(d: BranchDetails, current: boolean, home: (path: string) => string): DeleteVerdict {
  if (d.remote) return { kind: 'no', why: 'it’s only on the remote' }
  if (d.trunk) return { kind: 'no', why: 'it’s the default branch, which stays' }
  if (current) return { kind: 'no', why: 'it’s checked out here, so switch to another first' }
  if (d.worktree) return { kind: 'no', why: `it’s checked out in ${home(d.worktree)}, so remove that worktree first` }
  if (d.merged) return { kind: 'safe', why: typeof d.merged === 'object' ? `merged #${d.merged.pr}` : 'merged' }
  if (d.only === null) return { kind: 'no', why: 'git couldn’t say what deleting it would lose' }
  if (d.only === 0)
    return { kind: 'safe', why: d.onRemote ? `every commit is on ${d.onRemote}` : 'every commit is on another branch' }
  return { kind: 'loses', commits: d.only }
}

/**
 * Whether Delete on GitHub is offered: only once merged, for a branch the remote has, that isn't
 * the default one and has no open pull request into it (GitHub would close those).
 */
export function remoteDeletable(d: BranchDetails): boolean {
  return !!d.onRemote && !!d.merged && !d.trunk && d.under.length === 0
}

/** The folder chip's count: "4 worktrees, 2 merged", "1 worktree". */
export function worktreeCountText({ worktrees, merged }: { worktrees: number; merged: number }): string {
  return `${worktrees} worktree${worktrees === 1 ? '' : 's'}${merged ? `, ${merged} merged` : ''}`
}
