import { checksSummary, countedChecks } from '@shared/git'
import type { PullRequestCheck } from '@shared/github'
import type { GhAnswer, GhProblem } from '@shared/settled'
import type { Chat, ChatWorktree, ChecksNotice, WorktreePullRequest } from '@shared/types'
import { branchWatched } from '@shared/worktrees'
import type { BranchPullRequest } from './github'
import { runGit } from './run-git'
import { mergedBy } from './settled'

/**
 * Merged, so mark it done? (15.3b) A chat working on a branch of its own asks GitHub now and then
 * about that branch's pull request, and keeps what it heard with its worktree (`pr`): when it has
 * merged with everything on the branch in it, the chat asks you, quietly, whether it's done. It
 * never marks a chat done itself, and a closed pull request asks nothing.
 *
 * While it's open, its checks too (15.5): the chat is told once when they pass, having run, and when
 * one that counts fails, with a mark on its row and a line above its composer, and a notification
 * when the window's hidden.
 */

/** How often main calls `tick`: as often as it asks while checks run. */
export const PR_WATCH_TICK_MS = 60_000
/** How often it asks while a chat has a pull request open and nothing running. */
export const PR_WATCH_EVERY_MS = 5 * 60_000
/** Showing the window asks again, but not more often than this. */
const SHOWN_GAP_MS = 60_000
/**
 * How long each chat waits to be asked again, by what it heard last (end-of-phase review of Phase
 * 15): asking every chat whenever one's checks ran cost about 2,300 `gh` calls an hour with 15.
 * A minute while its own checks run, five while it's open, a quarter of an hour with none yet, an
 * hour once it merged or closed, its branch went, or its remote isn't on GitHub.
 */
export const PR_PACE_MS = {
  running: PR_WATCH_TICK_MS,
  open: PR_WATCH_EVERY_MS,
  none: 15 * 60_000,
  ended: 60 * 60_000,
} as const

export interface PrWatchDeps {
  listChats(): Promise<Chat[]>
  /**
   * Keeps `pr` with the chat's worktree at `top`, read again first: asking GitHub takes seconds, in
   * which the worktree may have been turned off or removed.
   */
  /** `branch`: the one asked about, so an answer that comes after a switch (15.11) isn't kept. */
  savePr(chatId: string, top: string, pr: WorktreePullRequest, branch?: string): Promise<unknown>
  /** The branch's pull requests (`branchPullRequests`), newest first, or null without `gh`. */
  pullRequests(tree: ChatWorktree): Promise<GhAnswer<BranchPullRequest[]> | null>
  /** Pull request `pr`'s checks (`pullRequestChecks`), asked in the repo, or null without `gh`. */
  checks(tree: ChatWorktree, pr: number): Promise<GhAnswer<PullRequestCheck[]> | null>
  /** A new notice about a chat's checks (15.5): main shows a notification if the window's hidden. */
  noticed(chatId: string, pr: WorktreePullRequest, notice: ChecksNotice): void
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

/** Who a pass asks: every chat, those whose turn has come, or those plus open ones (shown). */
type Which = 'all' | 'paced' | 'shown'

export class PullRequestWatch {
  private askedAt = -Infinity
  /** When each chat was last asked, and how long until it's asked again (`PR_PACE_MS`). */
  private readonly asked = new Map<string, { at: number; every: number }>()
  private running: Promise<void> | null = null
  private readonly told = new Set<GhProblem>()

  constructor(private readonly deps: PrWatchDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  /**
   * The window showed, or the Mac woke: asks, unless it did a minute ago. A chat with a pull request
   * open is asked then even if its turn hasn't come; the rest keep their pace.
   */
  shown(): Promise<void> {
    return this.now() - this.askedAt < SHOWN_GAP_MS ? Promise.resolve() : this.ask('shown')
  }

  /** Every minute: asks the chats whose turn has come (`PR_PACE_MS`). */
  tick(): Promise<void> {
    return this.ask('paced')
  }

  /** Asks about every watched chat's branch now, one at a time (a merge just happened). */
  run(): Promise<void> {
    return this.ask('all')
  }

  private ask(which: Which): Promise<void> {
    this.running ??= this.pass(which).finally(() => (this.running = null))
    return this.running
  }

  /** Whether `chat`'s turn has come: never asked yet, or its pace (`PR_PACE_MS`) since. */
  private due(chat: Chat & { worktree: ChatWorktree }, now: number, which: Which): boolean {
    const last = this.asked.get(chat.id)
    if (which === 'all' || !last) return true
    const every = which === 'shown' && chat.worktree.pr?.state === 'OPEN' ? SHOWN_GAP_MS : last.every
    // A little early rather than a minute late: ticks don't land on the dot.
    return now - last.at >= every - PR_WATCH_TICK_MS / 2
  }

  private async pass(which: Which): Promise<void> {
    const now = this.now()
    const watching = (await this.deps.listChats()).filter(watched)
    const chats = watching.filter((chat) => this.due(chat, now, which))
    // Chats no longer watched (done, deleted) are forgotten.
    const ids = new Set(watching.map((chat) => chat.id))
    for (const id of this.asked.keys()) if (!ids.has(id)) this.asked.delete(id)
    // A pass with nothing to ask doesn't count: the window showing at launch, before any chat has a
    // worktree, mustn't put off the first real ask.
    if (chats.length) this.askedAt = now
    for (const chat of chats) {
      const tree = chat.worktree
      const pace = (every: number): void => void this.asked.set(chat.id, { at: now, every })
      // A removed worktree whose branch went outside pockagent can never show merged: nothing to ask.
      if (tree.removedAt && !(await branchThere(tree))) {
        pace(PR_PACE_MS.ended)
        continue
      }
      const answer = await this.deps.pullRequests(tree).catch(() => 'failed' as const)
      // One chat's failure is that chat's: the rest still get asked, and it's asked again later.
      if (answer === 'failed') {
        pace(PR_PACE_MS.open)
        continue
      }
      // No gh at all: nothing to say, as the pull request chip says nothing.
      if (!answer) return
      if (!answer.ok) {
        if (answer.problem === 'signed-out' || answer.problem === 'no-gh') {
          if (!this.told.has(answer.problem)) this.deps.problem(answer.problem, answer.message)
          this.told.add(answer.problem)
          return
        }
        // Its remote isn't on GitHub (end-of-phase review): it won't be, soon. Slow, offline: later.
        pace(answer.problem === 'not-github' ? PR_PACE_MS.ended : PR_PACE_MS.open)
        continue
      }
      const next = await this.heard(tree, answer.value)
      pace(
        !next
          ? PR_PACE_MS.none
          : next.state !== 'OPEN'
            ? PR_PACE_MS.ended
            : next.checks === 'pending'
              ? PR_PACE_MS.running
              : PR_PACE_MS.open,
      )
      if (next && JSON.stringify(next) !== JSON.stringify(tree.pr ?? null)) {
        await this.deps.savePr(chat.id, tree.top, next, tree.branch)
        const notice = next.checksNotice
        if (notice && JSON.stringify(notice) !== JSON.stringify(tree.pr?.checksNotice ?? null))
          this.deps.noticed(chat.id, next, notice)
      }
    }
  }

  /** What the branch's pull requests say now, keeping Not now for the same one. */
  private async heard(tree: ChatWorktree, prs: BranchPullRequest[]): Promise<WorktreePullRequest | null> {
    const merged = await mergedBy(tree, prs).catch(() => null)
    const pr = merged ?? prs[0]
    if (!pr) return null
    const before = tree.pr?.number === pr.number ? tree.pr : undefined
    const next: WorktreePullRequest = {
      number: pr.number,
      url: pr.url,
      state: pr.state,
      merged: merged === pr,
      ...(before?.notNow && { notNow: true }),
    }
    if (pr.state !== 'OPEN') return next
    const answer = await this.deps.checks(tree, pr.number).catch(() => null)
    // No answer this time: what it heard last stands, if it's about the same commit.
    if (!answer?.ok) return before?.head === pr.head ? { ...next, ...checksOf(before) } : next
    return { ...next, ...checksAt(pr, answer.value, before) }
  }
}

/** The checks fields of `pr`, to carry over. */
const checksOf = (pr: WorktreePullRequest): Partial<WorktreePullRequest> => ({
  head: pr.head,
  checks: pr.checks,
  ...(pr.checksNotice && { checksNotice: pr.checksNotice }),
})

/**
 * The checks fields for `pr` at its head now, and what to tell the chat (15.5). Failing is told as
 * soon as it's seen, once a commit and set of failures. Passing only once it's been seen running or
 * failing at that commit: a pull request first seen green (at launch, say) isn't news. Running
 * again, or a new commit, takes the last notice away, as it no longer says how things are.
 */
export function checksAt(
  pr: BranchPullRequest,
  list: PullRequestCheck[],
  before: WorktreePullRequest | undefined,
): Partial<WorktreePullRequest> {
  const checks = checksSummary(list)
  const same = before?.head === pr.head
  const kept = same && before?.checksNotice?.checks === checks ? before.checksNotice : undefined
  let notice: ChecksNotice | undefined
  if (checks === 'failing') {
    const failed = countedChecks(list).filter((c) => c.bucket === 'fail' || (c.required && c.bucket === 'cancel'))
    const fresh = { head: pr.head, checks, failed: failed.map((c) => c.name), link: failed[0]?.link || pr.url }
    // The same failures in another order are the same news.
    const sameFailures = kept && [...kept.failed].sort().join('\n') === [...fresh.failed].sort().join('\n')
    notice = sameFailures ? kept : fresh
  } else if (checks === 'passing') {
    // Ran since it last looked, or a fix pushed after failing went green (a new commit's checks
    // can finish between two looks five minutes apart, never seen pending).
    const ran = (same && before?.checks === 'pending') || before?.checks === 'failing'
    notice = kept ?? (ran ? { head: pr.head, checks, failed: [], link: pr.url } : undefined)
  }
  return { head: pr.head, checks, ...(notice && { checksNotice: notice }) }
}

/** Whether `tree`'s branch is still in its repo. */
const branchThere = (tree: ChatWorktree): Promise<boolean> =>
  runGit(tree.repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${tree.branch}`]).then(
    () => true,
    () => false,
  )
