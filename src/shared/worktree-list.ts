import { keptLines, type Settled } from './settled'

/**
 * Every worktree of a repo, whoever made it (15.4): what ⌘K's Worktrees… lists, with 15.2's answer
 * for each, so Remove and Clean up merged go by the same rules as Mark done.
 */

/** Who made a worktree, from where it is. */
export type WorktreeMaker = 'pockagent' | 'claude-code' | 'codex' | 't3' | 'other'

export const WORKTREE_MAKERS: Record<WorktreeMaker, string> = {
  pockagent: 'pockagent',
  'claude-code': 'Claude Code',
  codex: 'Codex',
  t3: 'T3 Code',
  other: 'you',
}

export interface WorktreeEntry {
  /** Its top. */
  path: string
  /** Checked out there, or null when detached. */
  branch: string | null
  /**
   * The branch 15.2 judged, which Remove deletes once merged: a pockagent chat's own branch, as
   * tidying judges it, even when an agent switched to another in its worktree (Review 1); else the
   * one checked out.
   */
  branchJudged: string | null
  /** The repo's own checkout: listed, never removed. */
  main: boolean
  maker: WorktreeMaker
  /** The pockagent chat it's for, if one has it. */
  chatId: string | null
  /** Its latest commit. */
  commit: { hash: string; subject: string; at: number } | null
  /** Ahead and behind the default branch, when there's one to count from. */
  ahead: number | null
  behind: number | null
  /** 15.2's answer: merged, pushed, kept and why. Null for the main checkout. */
  settled: Settled | null
  /**
   * Another tool's, with a file changed in the last hour: an agent may be working there now, so
   * Clean up skips it. pockagent knows its own chats, so its own are never busy this way.
   */
  busy: boolean
  /**
   * Why a pockagent chat still needs it, if one does: "“Fix the login” is replying in it", or a chat
   * not done linked to a folder in it, which nothing would make again. Remove and Clean up leave it.
   */
  usedBy: string | null
}

/**
 * What Clean up merged would take (15.4): merged worktrees nothing would be lost from, pockagent's
 * own unless `others`, no other tool's with a file changed in the last hour, and none a chat still
 * needs. Least sure first: other tools', then ones merged by their commits being in the default
 * branch rather than by a pull request.
 */
export function cleanUpList(entries: WorktreeEntry[], others: boolean): WorktreeEntry[] {
  const sure = (e: WorktreeEntry): number => (e.maker !== 'pockagent' ? 0 : e.settled?.merged === 'in-base' ? 1 : 2)
  return entries
    .filter(
      (e) =>
        !e.main &&
        !e.busy &&
        !e.usedBy &&
        !!e.settled?.removable &&
        !!e.settled.merged &&
        (others || e.maker === 'pockagent'),
    )
    .sort((a, b) => sure(a) - sure(b))
}

/** A worktree's state in a few words, for its row: "merged #518", "kept: 2 changed files". */
export function worktreeState(entry: WorktreeEntry): string {
  const s = entry.settled
  if (entry.main) return 'the project'
  if (!s) return ''
  if (s.gone) return 'folder deleted'
  // What would be lost comes first: a merged one with a file changed since still has work there.
  if (!s.removable) return `kept: ${keptLines(s)}`
  if (s.merged) return typeof s.merged === 'object' ? `merged #${s.merged.pr}` : 'merged'
  return s.pushed ? 'pushed' : ''
}
