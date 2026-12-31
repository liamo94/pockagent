import type { PullRequestCheck, PullRequestInfo } from './github'
import type { ChecksNotice, RepoState } from './types'
import { namesList } from './merges'

/**
 * The linked folder's branch (Liam): the header's branch chip and ⌘K's Switch branch…, from git in
 * core/folders/branches.ts. The branch's pull request, and the stack it's in, come from `gh`.
 */

/** Where the folder's repo is: its branch, how far it is from its upstream, what's changed. */
export interface BranchStatus {
  /** The repo's top folder. */
  root: string
  /** The branch checked out, or null when HEAD is detached. */
  branch: string | null
  /** The commit checked out, short, or null in a repo with no commits yet. */
  commit: string | null
  /** The branch it pulls from and pushes to, as `origin/main`, or null with none. */
  upstream: string | null
  /** Commits here that the upstream doesn't have (to push), as of the last fetch. */
  ahead: number
  /** Commits on the upstream that aren't here (to pull), as of the last fetch. */
  behind: number
  /** Files changed, staged or not, and new ones: what a switch carries with it. */
  changed: number
}

/** A branch Switch branch… lists. */
export interface BranchRef {
  /** As `git switch` takes it: `feature`, or for one only on a remote, `origin/feature`. */
  name: string
  /** Only on a remote, so switching to it makes a local branch that tracks it. */
  remote: boolean
  /** The one checked out here. */
  current: boolean
  /** Checked out in another worktree, which git won't let this one switch to: that folder. */
  elsewhere: string | null
  /** Its latest commit's time, in ms. */
  at: number
}

/** The branch's pull request and the open ones it's stacked on and under, bottom first. */
export interface BranchPullRequests {
  pr: PullRequestInfo
  /** Just `[pr]` when it isn't in a stack. */
  stack: PullRequestInfo[]
  /**
   * Built on pull request `below`, which merged by squash or rebase, so it still has that one's old
   * commits up to `past` (15.10a): Update branch restacks it. `unknown` when GitHub couldn't say.
   */
  restack?: { below: number; past: string } | { unknown: string }
}

/** The short form of a status's place: the branch, or the commit when detached. */
export const branchLabel = (status: BranchStatus): string =>
  status.branch ?? (status.commit ? `${status.commit} (detached)` : 'no commits yet')

/**
 * The stack a pull request is in: the open ones its base branch is the head of, down to one into
 * the default branch, then the ones on top of it, as Graphite and `gh stack` stack them. A branch
 * with two on top of it follows the first. Pull requests from forks are left out, since their
 * branch names are another repo's.
 */
export function pullRequestStack(
  current: PullRequestInfo,
  open: PullRequestInfo[],
  defaultBranch: string | null = null,
): PullRequestInfo[] {
  const own = open.filter((p) => !p.fork && p.number !== current.number)
  const seen = new Set([current.head])
  const below: PullRequestInfo[] = []
  // The default branch ends a stack: a pull request from it (main → release) isn't one below, and
  // ones into it aren't on top of one from it (group B review).
  if (defaultBranch) seen.add(defaultBranch)
  for (let base = current.base; !seen.has(base);) {
    const pr = own.find((p) => p.head === base)
    if (!pr) break
    below.unshift(pr)
    seen.add(base)
    base = pr.base
  }
  const above: PullRequestInfo[] = []
  // A merged or closed one has nothing open on top of it worth showing.
  for (let head = current.head; current.state === 'OPEN' && head !== defaultBranch;) {
    const pr = own.find((p) => p.base === head && !seen.has(p.head))
    if (!pr) break
    above.push(pr)
    seen.add(pr.head)
    head = pr.head
  }
  return [...below, current, ...above]
}

/**
 * The checks that decide whether a pull request is green (15.5): its required ones when the repo has
 * any, else every check that started. A failed check that isn't required doesn't make it red: on
 * pockagent's own repo the macOS job is often cancelled for want of a Mac, and nothing waits on it.
 */
export function countedChecks(list: PullRequestCheck[]): PullRequestCheck[] {
  const required = list.filter((check) => check.required)
  return required.length ? required : list.filter((check) => check.bucket !== 'skipping')
}

/**
 * How a pull request's checks are going, from the counted ones: failing when one failed (or a
 * required one was cancelled, so it can't pass), pending while one runs, passing when all did.
 * Null with no checks. A cancelled check that isn't required counts for nothing.
 */
export function checksSummary(list: PullRequestCheck[] | null | undefined): PullRequestInfo['checks'] {
  if (!list?.length) return null
  const counted = countedChecks(list)
  if (counted.some((check) => check.bucket === 'fail' || (check.required && check.bucket === 'cancel')))
    return 'failing'
  if (counted.some((check) => check.bucket === 'pending')) return 'pending'
  return 'passing'
}

/**
 * The checks line for a tooltip: how the counted ones are going, then any other check that failed,
 * by name, so a red optional check isn't hidden. "2 required checks passing · Tests (macOS)
 * cancelled".
 */
export function checksLine(list: PullRequestCheck[] | null | undefined): string {
  if (!list?.length) return ''
  const counted = countedChecks(list)
  const required = counted.some((check) => check.required)
  const n = counted.length
  const summary = checksSummary(list)
  const head = `${n} ${required ? 'required ' : ''}check${n === 1 ? '' : 's'} ${summary}`
  const others = list
    .filter((check) => !counted.includes(check) && (check.bucket === 'fail' || check.bucket === 'cancel'))
    .map((check) => `${check.name} ${check.bucket === 'fail' ? 'failed' : 'cancelled'}`)
  return [head, ...others].join(' · ')
}

/**
 * What a branch's pull request chip says about it: state, then conflicts and checks while it's
 * open. GitHub's own words, as its page has them.
 */
export function pullRequestStatus(pr: PullRequestInfo): string {
  if (pr.state === 'MERGED') return 'merged'
  if (pr.state === 'CLOSED') return 'closed'
  const conflicts = pr.conflicts ? `, conflicts with ${pr.base}` : ''
  const checks = pr.checks ? `, checks ${pr.checks}` : ''
  return `${pr.draft ? 'draft' : 'open'}${conflicts}${checks}`
}

/** "3 to pull, 1 to push", or '' when it's level with its upstream. */
export function aheadBehind(status: BranchStatus): string {
  const parts: string[] = []
  if (status.behind) parts.push(`${status.behind} to pull`)
  if (status.ahead) parts.push(`${status.ahead} to push`)
  return parts.join(', ')
}

/** A new branch's name as git would take it, or the reason it won't. */
export function branchNameProblem(name: string): string | null {
  if (!name) return 'Type a name for the branch.'
  if (/\s/.test(name)) return 'A branch name can’t have spaces.'
  if (/\.\.|[~^:?*[\\]|@\{|\/\/|^[-/.]|[/.]$|\.lock$/.test(name) || name === '@')
    return `git won’t take “${name}” as a branch name.`
  return null
}

/**
 * What a checks notice says (15.5): "#518's checks passed", "#518: Check failed", "#518: Lint and 2
 * more failed".
 */
export function checksNoticeText(pr: number, notice: ChecksNotice): string {
  if (notice.checks === 'passing') return `#${pr}’s checks passed`
  const [first, ...rest] = notice.failed
  if (!first) return `#${pr}’s checks failed`
  return `#${pr}: ${first}${rest.length ? ` and ${rest.length} more` : ''} failed`
}

/** What Update branch did (15.8, core/folders/update-branch.ts), enough to put it back. */
export interface UpdateDone {
  /** Main's name for it, which Undo asks for by: what to put back never comes from the window. */
  id: string
  folder: string
  /** The local branch, `feature`. */
  branch: string
  remote: string
  /** Its branch on the remote, `feature` (usually the same name), or null when it was never pushed. */
  upstream: string | null
  /** The base it went onto, `main`, and the commit that was. */
  base: string
  onto: string
  /** The branch's commit before and after. */
  before: string
  after: string
  /** The remote's tip when fetched, which the push replaced: null when there was none. */
  remoteBefore: string | null
  /** How many commits were replayed. */
  replayed: number
  /** How many of them the remote didn't have before: pushed for the first time (15.8 review). */
  unpushed: number
  /** Whether the push went; when it didn't, why (`pushed` false with no reason: nothing to push). */
  pushed: boolean
  pushError?: string
  /** The push failed and the branch was put back as it was here (a waiting merge's update, 15.8b). */
  putBack?: boolean
  /** The chat's agent fixed conflicts on the way (15.9): in how many rounds, and which files. */
  fixed?: { rounds: number; files: string[] }
  /** A restack (15.10a): pull request `pr` below it merged, and its old commits were left out. */
  past?: { pr: number }
  /** Pull's rebase (15.10c): onto its own upstream (`base`), which had `incoming` new commits. */
  pulled?: { incoming: number }
}

/** One of pockagent's stashes (15.10b), offered back on the branch it was made on. */
export interface KeptStash {
  sha: string
  branch: string
  /** When it was made. */
  at: number
  /** How many files it holds, ones not tracked included. */
  files: number
}

/** How a switch went (15.10b). */
export type SwitchResult =
  | {
      state: 'switched'
      branch: string
      /** Your changes were stashed first, on this branch, and how many files. */
      stashed?: { from: string; files: number }
      /** A stash of ours made on the branch switched to: Bring them back offers it. */
      kept?: KeptStash
    }
  | {
      /** Nothing changed: these files' changes would be lost, `ignored` ones written over. */
      state: 'in-the-way'
      branch: string
      files: string[]
      ignored: string[]
    }

/** A commit, as Pull's offer lists it (15.10c). */
export interface CommitLine {
  sha: string
  subject: string
}

/**
 * Pull that can't fast-forward (15.10c, core/folders/pull.ts): what a rebase onto the upstream
 * would replay, kept in main by `id`, which Rebase asks for.
 */
export interface PullOffer {
  id: string
  branch: string
  /** In words: `origin/main`, or a local branch's name. */
  upstream: string
  /** New commits there. */
  incoming: number
  /** The commits a rebase replays, oldest first (the first 20), and how many in all. */
  replay: CommitLine[]
  replaying: number
  /** Commits the branch has that the upstream dropped (it was force-pushed): left out. */
  leftOut: CommitLine[]
  leavingOut: number
  /** The branch has merge commits of its own, which a rebase would flatten: no Rebase offered. */
  merges: boolean
  /** Other branches (`feat`, `origin/feat`) with the commits replayed, which keep the old copies. */
  alsoOn: string[]
  /**
   * Files with changes not committed, which a rebase refuses to start over: no Rebase offered, and
   * they're named instead (Review 3).
   */
  uncommitted: string[]
  /** The chat whose agent fixes conflicts (15.9: the one whose own worktree this is), if any. */
  fixer?: { chatId: string; title: string }
}

export type PullResult =
  { state: 'pulled'; branch: string; upstream: string; commits: number } | { state: 'diverged'; offer: PullOffer }

export type UpdateResult =
  | { state: 'updated'; done: UpdateDone }
  | { state: 'current'; branch: string; base: string }
  | {
      state: 'conflicts'
      branch: string
      base: string
      files: string[]
      /** The agent tried (15.9) and this stopped it; the branch is back as it was. */
      stopped?: string
      rounds?: number
    }

/**
 * How a conflict fix ended (15.9), kept on pockagent's last message to the agent: the chat shows it
 * as a line under the reply.
 */
export interface ConflictReport {
  /** `fixed`: the rebase went through (pushed or not, as `said` says); `stopped`: it was put back. */
  outcome: 'fixed' | 'stopped'
  branch: string
  base: string
  /** The files the agent fixed. */
  files: string[]
  rounds: number
  /** The whole story in a sentence: `updatedText`, or why it stopped. */
  said: string
  /** What the agent's replies cost, when the provider says (none on a plan). */
  cost: number | null
  /** Stopped, and pockagent couldn't put the branch back as it was (`said` says how to): false. */
  putBack?: boolean
  /** Fixed: whether it was pushed (Pull's rebase never is, Review 3). */
  pushed?: boolean
  /** Fixed, then put back by Undo (Review 3). */
  undone?: boolean
}

/**
 * The report's line: "Fixed conflicts in a.ts over 2 commits and pushed", "Fixed conflicts in a.ts,
 * then undone", "Stopped fixing conflicts: feature is back as it was".
 */
export function conflictLine(report: ConflictReport): string {
  const files = report.files.length === 1 ? report.files[0]! : `${report.files.length} files`
  if (report.outcome === 'stopped')
    return report.putBack === false
      ? `Stopped fixing conflicts: ${report.branch} isn’t back as it was yet`
      : `Stopped fixing conflicts: ${report.branch} is back as it was`
  // Reports from before Review 3 don't say whether it was pushed: nothing added.
  const after = report.undone
    ? `, then undone: ${report.branch} is back as it was`
    : report.pushed === true
      ? ' and pushed'
      : report.pushed === false
        ? ', not pushed'
        : ''
  return `Fixed conflicts in ${files}${report.rounds > 1 ? ` over ${report.rounds} commits` : ''}${after}`
}

/** What Update branch did, in a line for the toast: "Moved feature’s 3 commits onto main’s latest and pushed them." */
export function updatedText(done: UpdateDone): string {
  const one = done.replayed === 1
  const fixed = done.fixed
    ? `Fixed conflicts in ${done.fixed.files.length === 1 ? done.fixed.files[0] : `${done.fixed.files.length} files`} and moved`
    : 'Moved'
  if (done.pulled) return pulledText(done, fixed)
  const moved = `${fixed} ${done.branch}’s ${one ? 'commit' : `${done.replayed} commits`} onto ${done.base}’s latest${done.past ? `, leaving out #${done.past.pr}’s old commits` : ''}`
  // Commits nobody had pushed go out too: said, so they aren't pushed unseen (15.8 review).
  const first = !done.unpushed
    ? ''
    : done.unpushed === done.replayed
      ? `, for the first time`
      : `, ${done.unpushed} of them for the first time`
  if (done.pushed) return `${moved}${done.past ? ',' : ''} and pushed ${one ? 'it' : 'them'}${first}.`
  if (done.pushError) return `${moved}, but the push failed: ${done.pushError}`
  return `${moved}. ${done.branch} isn’t on ${done.remote}, so nothing was pushed.`
}

/** Up to three subjects in quotes, then how many more. */
function subjects(list: CommitLine[], total: number): string {
  const named = list.slice(0, 3).map((c) => `“${c.subject}”`)
  return total > named.length ? `${named.join(', ')} and ${total - named.length} more` : namesList(named)
}

/** Up to three names, then how many more. */
const someOf = (names: string[]): string =>
  names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : namesList(names)

/**
 * What a rebase after Pull would do, in words (15.10c), for the chat `here`: what it replays, and
 * who fixes a conflict. When it can't (merges, changes not committed), why instead.
 */
export function pullOfferText(offer: PullOffer, here?: string | null): string {
  const { branch, upstream, incoming, replaying, leavingOut } = offer
  const moved = `${branch} and ${upstream} have both moved on, with ${incoming} new commit${incoming === 1 ? '' : 's'} there.`
  if (offer.merges)
    return `${moved} ${branch} has merge commits of its own, which a rebase would flatten. Merge it in a terminal.`
  // Rebase would refuse (Review 3): named, rather than offered.
  if (offer.uncommitted.length)
    return `${moved} To rebase, commit or stash your changes to ${someOf(offer.uncommitted)} first, then pull again.`
  const replays = replaying
    ? `Rebase replays your ${replaying === 1 ? 'commit' : replaying} here on top: ${subjects(offer.replay, replaying)}.`
    : `${upstream} has all of ${branch}’s changes already: Rebase moves ${branch} to it.`
  const dropped = leavingOut
    ? ` ${upstream} no longer has ${subjects(offer.leftOut, leavingOut)}, which ${branch} has: Rebase leaves ${leavingOut === 1 ? 'it' : 'them'} out.`
    : ''
  const also = offer.alsoOn.length
    ? ` ${someOf(offer.alsoOn)} ${offer.alsoOn.length === 1 ? 'keeps' : 'keep'} the old copies.`
    : ''
  // Where a conflict goes (Review 3): the agent of the chat whose own worktree this is, or nowhere.
  const fixer = offer.fixer
  const conflict = !replaying
    ? ''
    : fixer
      ? ` If it conflicts, ${fixer.chatId === here ? 'this chat’s' : `“${fixer.title}”’s`} agent fixes the conflicts, and Abort stops it.`
      : ' If it conflicts, it stops and changes nothing.'
  return `${moved} ${replays}${dropped}${also}${conflict}`
}

/** Pull's rebase (15.10c), as the toast says it: nothing is pushed. */
function pulledText(done: UpdateDone, fixed: string): string {
  if (!done.replayed) return `${fixed} ${done.branch} to ${done.base}, which had its commits already.`
  const n = done.pulled!.incoming
  const verb = done.fixed ? fixed.replace(/moved$/, 'rebased') : 'Rebased'
  return `${verb} ${done.branch}’s ${done.replayed === 1 ? 'commit' : `${done.replayed} commits`} onto ${done.base}’s ${n === 1 ? 'new one' : `${n} new ones`}. Nothing was pushed.`
}

/**
 * How an update ended, in a line for the report under the conflict fix's reply (15.9): as the toast
 * says it, or why the fix stopped; empty when there was nothing to say.
 */
export function updateSaid(result: UpdateResult): string {
  if (result.state === 'updated')
    return result.done.putBack
      ? `${result.done.fixed ? 'Fixed the conflicts, but the' : 'The'} push failed (${result.done.pushError ?? 'GitHub refused it'}), so ${result.done.branch} is back as it was.`
      : updatedText(result.done)
  if (result.state === 'conflicts' && result.stopped) return `${result.stopped} ${result.branch} is back as it was.`
  return ''
}

/**
 * A reply whose files are all committed already, as when the agent committed its fix itself (Fix
 * it, Review 3 of Phase 15): its Changed row offers no Commit, and no Undo, which would put the
 * files back as a new change while the commit stays. `next` is what's left for its git panel: Push
 * when the branch has commits its remote doesn't, or a pull request for ones on the default
 * branch, which pockagent doesn't push itself. Null while some are still to commit, when they were
 * thrown away or changed since rather than committed (`committed`), or with no answer.
 */
export function committedReply(state: RepoState | null): { next: 'push' | 'pull-request' | null } | null {
  // Committed as the reply left them: not thrown away, which leaves nothing to commit too.
  if (!state?.committed || state.uncommitted.length) return null
  if (!state.remote || !state.branch) return { next: null }
  if (state.branch === state.base) return { next: state.ahead ? 'pull-request' : null }
  return { next: state.ahead !== 0 ? 'push' : null }
}
