import type { GhAnswer, GhProblem } from '@shared/settled'
import type { Chat, ChatWorktree, WorktreePullRequest } from '@shared/types'
import { branchWatched } from '@shared/worktrees'
import type { BranchPullRequest } from './github'
import { runGit } from './run-git'
import { mergedBy } from './settled'

/**
 * Merged, so mark it done? (15.3b) A chat working on a branch of its own asks GitHub now and then
 * about that branch's pull request, and keeps what it heard with its worktree (`pr`): when it has
 * merged with everything on the branch in it, the chat asks you, quietly, whether it's done. It
 * never marks a chat done itself, and a closed pull request asks nothing.
 */

/** How often it asks while a chat has a pull request open. */
export const PR_WATCH_EVERY_MS = 5 * 60_000
/** Showing the window asks again, but not more often than this. */
const SHOWN_GAP_MS = 60_000

export interface PrWatchDeps {
  listChats(): Promise<Chat[]>
  /**
   * Keeps `pr` with the chat's worktree at `top`, read again first: asking GitHub takes seconds, in
   * which the worktree may have been turned off or removed.
   */
  savePr(chatId: string, top: string, pr: WorktreePullRequest): Promise<unknown>
  /** The branch's pull requests (`branchPullRequests`), newest first, or null without `gh`. */
  pullRequests(tree: ChatWorktree): Promise<GhAnswer<BranchPullRequest[]> | null>
  /** Tells you once why GitHub can't be asked (gh signed out, say). */
  problem(problem: GhProblem, message: string): void
  now?(): number
}

/**
 * The chats it watches: not done, with a worktree of their own whose branch is still there, even
 * with the worktree removed (Review 1): its pull request can still merge.
 */
const watched = (chat: Chat): chat is Chat & { worktree: ChatWorktree } =>
  !chat.archivedAt && !chat.deletedAt && !!branchWatched(chat.worktree)

export class PullRequestWatch {
  private askedAt = -Infinity
  private running: Promise<void> | null = null
  private readonly told = new Set<GhProblem>()

  constructor(private readonly deps: PrWatchDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  /** The window showed, or the Mac woke: asks, unless it did a minute ago. */
  shown(): Promise<void> {
    return this.now() - this.askedAt < SHOWN_GAP_MS ? Promise.resolve() : this.run()
  }

  /** Every few minutes: asks only while a chat has a pull request open. */
  async tick(): Promise<void> {
    const chats = await this.deps.listChats()
    if (chats.some((chat) => watched(chat) && chat.worktree.pr?.state === 'OPEN')) await this.run()
  }

  /** Asks about every watched chat's branch, one at a time. */
  run(): Promise<void> {
    this.running ??= this.pass().finally(() => (this.running = null))
    return this.running
  }

  private async pass(): Promise<void> {
    const chats = (await this.deps.listChats()).filter(watched)
    // A pass with nothing to ask doesn't count: the window showing at launch, before any chat has a
    // worktree, mustn't put off the first real ask.
    if (chats.length) this.askedAt = this.now()
    for (const chat of chats) {
      const tree = chat.worktree
      // A removed worktree whose branch went outside pockagent can never show merged: nothing to ask.
      if (tree.removedAt && !(await branchThere(tree))) continue
      const answer = await this.deps.pullRequests(tree).catch(() => 'failed' as const)
      // One chat's failure is that chat's: the rest still get asked.
      if (answer === 'failed') continue
      // No gh at all: nothing to say, as the pull request chip says nothing.
      if (!answer) return
      if (!answer.ok) {
        if (answer.problem === 'signed-out' || answer.problem === 'no-gh') {
          if (!this.told.has(answer.problem)) this.deps.problem(answer.problem, answer.message)
          this.told.add(answer.problem)
          return
        }
        // Slow, offline: next time.
        continue
      }
      const next = await this.heard(tree, answer.value)
      if (next && JSON.stringify(next) !== JSON.stringify(tree.pr ?? null))
        await this.deps.savePr(chat.id, tree.top, next)
    }
  }

  /** What the branch's pull requests say now, keeping Not now for the same one. */
  private async heard(tree: ChatWorktree, prs: BranchPullRequest[]): Promise<WorktreePullRequest | null> {
    const merged = await mergedBy(tree, prs).catch(() => null)
    const pr = merged ?? prs[0]
    if (!pr) return null
    return {
      number: pr.number,
      url: pr.url,
      state: pr.state,
      merged: merged === pr,
      ...(tree.pr?.number === pr.number && tree.pr.notNow && { notNow: true }),
    }
  }
}

/** Whether `tree`'s branch is still in its repo. */
const branchThere = (tree: ChatWorktree): Promise<boolean> =>
  runGit(tree.repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${tree.branch}`]).then(
    () => true,
    () => false,
  )
