/**
 * What's safe to remove (15.2): whether a chat's worktree can go without losing anything, and
 * whether its branch can. One answer for Mark done, Clean up merged and the Worktrees… list, so none
 * of them guesses differently. `core/folders/settled.ts` works it out.
 */

/** Why asking GitHub's `gh` gave no answer, told apart so a watcher can say which. */
export type GhProblem = 'no-gh' | 'signed-out' | 'slow' | 'offline' | 'failed'

/** What `gh` said, or why it said nothing. */
export type GhAnswer<T> = { ok: true; value: T } | { ok: false; problem: GhProblem; message: string }

export const ghProblemLine: Record<GhProblem, string> = {
  'no-gh': 'GitHub’s gh isn’t installed',
  'signed-out': 'gh is signed out',
  slow: 'GitHub was slow to answer',
  offline: 'GitHub couldn’t be reached',
  failed: 'gh failed',
}

/** One reason a worktree stays: something in it that's nowhere else. */
export type Kept =
  | { kind: 'changes'; files: number }
  | { kind: 'commits'; commits: number }
  | { kind: 'stash'; stashes: number }
  | { kind: 'stopped'; what: 'rebase' | 'merge' | 'cherry-pick' | 'revert' }
  | { kind: 'submodules' }
  | { kind: 'ignored'; paths: string[] }
  | { kind: 'unknown'; why: string }

export interface Settled {
  /**
   * How its work reached the default branch: through a pull request that merged with this tip (a
   * squash or rebase merge counts), or by its commits being there. Null when it hasn't, or when
   * that can't be told (`github` says why).
   */
  merged: { pr: number } | 'in-base' | null
  /** Its commits are all on a remote branch, or merged. */
  pushed: boolean
  /** What stops the worktree going, in the order they're told. */
  kept: Kept[]
  /** The worktree can go: nothing in it is only there. Its branch stays. */
  removable: boolean
  /** The branch can go too: everything on it merged. */
  branchDeletable: boolean
  /** Why GitHub wasn't asked or didn't answer, if it wasn't or didn't. */
  github: GhProblem | null
  /** The worktree's folder is gone (deleted by hand), so only `git worktree prune` is left. */
  gone: boolean
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

const STOPPED: Record<Extract<Kept, { kind: 'stopped' }>['what'], string> = {
  rebase: 'a rebase stopped part-way',
  merge: 'a merge stopped part-way',
  'cherry-pick': 'a cherry-pick stopped part-way',
  revert: 'a revert stopped part-way',
}

/** One reason in words: "2 changed files", "3 commits only it has". */
export function keptLine(kept: Kept): string {
  switch (kept.kind) {
    case 'changes':
      return count(kept.files, 'changed file')
    case 'commits':
      return `${count(kept.commits, 'commit')} only it has`
    case 'stash':
      return count(kept.stashes, 'stash', 'stashes')
    case 'stopped':
      return STOPPED[kept.what]
    case 'submodules':
      return 'submodules'
    case 'ignored':
      return kept.paths.length === 1
        ? `${kept.paths[0]}, ignored by git, changed in it`
        : `${count(kept.paths.length, 'file')} ignored by git changed in it`
    case 'unknown':
      return `couldn’t tell (${kept.why})`
  }
}

/** Every reason, for "Kept: 2 changed files, 1 stash". */
export const keptLines = (settled: Pick<Settled, 'kept'>): string => settled.kept.map(keptLine).join(', ')
