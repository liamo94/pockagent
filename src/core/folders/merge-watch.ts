import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { UpdateResult } from '@shared/git'
import type { PullRequestCheck } from '@shared/github'
import { mergeActive, mergedPrs, namesList, type MergeLayer, type MergeMethod, type MergeRequest } from '@shared/merges'
import type { GhAnswer, GhProblem } from '@shared/settled'
import type { RestackFrom } from './restack'

/**
 * Merge when green (15.6). A chat asks for its pull request to be merged once the checks that count
 * pass; this watches every such request, asking GitHub every minute while one waits, and merges
 * the commit that went green through GitHub's REST API, with its `sha`, so a newer push can't slip
 * in. It isn't GitHub's auto-merge (Liam: off on pockagent's own repo, and bad with stacks), so it
 * only runs while pockagent does, and picks up again after a restart from what state.json keeps.
 *
 * One at a time (15.6c): requests into the same branch of a repo form a line, in the order asked.
 * Each merge moves the branch, so a pass merges at most one a line, and one ready behind another
 * that's still going to merge waits its turn. One that waits on a person (a failed check, a
 * review, conflicts) steps aside, so it doesn't hold up the rest.
 */

/** How often main calls `tick`. */
export const MERGE_WATCH_TICK_MS = 60_000
/** A required check listed but never started: given up on after this long, rather than for ever. */
export const MISSING_CHECK_MS = 60 * 60_000
/**
 * A required check not started holds the line this long: a new commit's checks can take a minute
 * or two to be listed, but one that never runs mustn't keep the rest waiting for the hour.
 */
export const MISSING_HOLD_MS = 5 * 60_000
/** With nothing required and nothing started, how long to wait for checks to appear before merging. */
export const NO_CHECKS_WAIT_MS = 2 * 60_000
/**
 * Green but held by GitHub (another rule, or still working it out) this long, it stops holding up
 * the ones behind it: a rule that never lets it merge mustn't stop the line for ever.
 */
export const HELD_MS = 15 * 60_000
/** How many times a request updates its branch itself (15.8b) before leaving it to you. */
export const MAX_UPDATES = 3
/**
 * How long GitHub may go on showing the commit a request updated its branch from (15.8b) before it
 * stops waiting (15.8 review): the push went somewhere else, or someone pushed the old one back.
 */
export const UPDATE_SHOWN_MS = 10 * 60_000
/**
 * A stack's merge job GitHub can't say anything about for this long (or says it doesn't know, 404)
 * is let go: the request goes back to waiting, so the next pass sees whether it merged, and Cancel
 * works again, rather than "Merging" for ever (group B review).
 */
export const JOB_LOST_MS = 10 * 60_000
/** GitHub can say it doesn't know a job it's only just started: a 404 counts after this long. */
export const JOB_404_AFTER_MS = 60_000
/**
 * The chat pushed twice and GitHub still shows the first: waited for this long, then taken as
 * someone else's (a force-push back to an older commit of the chat's looks the same).
 */
export const PUSH_LAG_MS = 2 * 60_000
/** Ended requests are kept this long, for the transcript's line, then forgotten. */
export const ENDED_KEPT_MS = 30 * 24 * 60 * 60_000

/** What GitHub says about a pull request, as much as merging needs (`gh pr view`). */
export interface PullRequestState {
  state: 'OPEN' | 'MERGED' | 'CLOSED'
  draft: boolean
  /**
   * GitHub's `mergeStateStatus`: CLEAN, UNSTABLE (a check that isn't required failed) and HAS_HOOKS
   * can merge; BLOCKED waits (checks, reviews); BEHIND needs an update; DIRTY has conflicts;
   * UNKNOWN is still being worked out.
   */
  mergeState: string
  /** REVIEW_REQUIRED, CHANGES_REQUESTED, APPROVED, or '' when the repo asks for none. */
  review: string
  head: string
  /** The branch it's from, whose pushes the chat's folder logs (`pushedFrom`). */
  branch: string
  base: string
  title: string
  url: string
}

/** What merging said: merged, or added to the merge queue, which merges it later. */
export type MergeDone = 'merged' | 'queued'

/** GitHub, through `gh` (core/folders/merge-github.ts), so tests can stand in for it. */
export interface MergeGitHub {
  view(folder: string, repo: string, pr: number): Promise<GhAnswer<PullRequestState>>
  checks(folder: string, repo: string, pr: number): Promise<GhAnswer<PullRequestCheck[]>>
  /** Whether it's in the repo's merge queue now (GitHub's `isInMergeQueue`). */
  inQueue(folder: string, repo: string, pr: number): Promise<GhAnswer<boolean>>
  /** The checks the base branch's rules require, by name. */
  required(folder: string, repo: string, base: string): Promise<GhAnswer<string[]>>
  /** The methods the repo allows into `base` (its settings, then its rules), and the one you last used. */
  methods(
    folder: string,
    repo: string,
    base: string,
  ): Promise<GhAnswer<{ allowed: MergeMethod[]; preferred: MergeMethod | null }>>
  merge(folder: string, repo: string, pr: number, sha: string, method: MergeMethod): Promise<GhAnswer<MergeDone>>
  /**
   * The open pull requests below `pr`, bottom first: its GitHub stack's (with the stack's number),
   * else a plain chain's, whose bases are each other's branches. `base` is where the bottom one
   * merges into: `pr`'s own base when nothing is below it.
   */
  below(folder: string, repo: string, pr: number): Promise<GhAnswer<StackBelow>>
  /**
   * Merges a layer of a GitHub stack and every one below it, which GitHub does in the background
   * (its plain merge refuses a stacked pull request): merged already, or the job to ask about
   * with `stackJob`.
   */
  mergeStack(folder: string, repo: string, pr: number, sha: string, method: MergeMethod): Promise<GhAnswer<StackJob>>
  /** How a stack's merge is going: still running, done, or failed and why. */
  stackJob(folder: string, repo: string, pr: number, job: string): Promise<GhAnswer<StackJob>>
  /**
   * Whether `base` has the commit `sha` in it: after a merge commit it does; after a squash or a
   * rebase it doesn't, so a branch on top of it needs restacking first.
   */
  contains(folder: string, repo: string, base: string, sha: string): Promise<GhAnswer<boolean>>
  /**
   * What `head` should be rebased past to restack it onto `base`, now that `below` merged
   * (restack.ts `restackFrom`): its old commits' head, none left, or why it can't be.
   */
  restackFrom(folder: string, repo: string, below: number, head: string, base: string): Promise<GhAnswer<RestackFrom>>
  /**
   * Whether the chat's folder's last push to `branch` was `sha`, from git's reflog, to tell the
   * chat's own push from someone else's (merge-github.ts `pushedFrom`).
   */
  pushedFrom(folder: string, branch: string, sha: string): Promise<OwnPush>
}

/**
 * Whose a new head is, from the chat's folder (`pushedFrom`): its last push (`pushed`); an older
 * commit than its last push (`ahead`: GitHub catching up, or someone force-pushed it back);
 * someone else's (`not`); or a clone that doesn't track the branch, so it can't tell (`unseen`).
 */
export type OwnPush = 'pushed' | 'ahead' | 'not' | 'unseen'

/** What's below a pull request (`MergeGitHub.below`). */
export interface StackBelow {
  stack: number | null
  base: string
  below: (MergeLayer & { url: string })[]
  /** Why it mustn't be merged: its chain goes into a branch that isn't one to merge into. */
  refused?: string
}

/** GitHub's async merge: still going (its job's id), merged, in a merge queue, or failed and why. */
export type StackJob =
  { state: 'running'; job: string } | { state: 'done' | 'queued' } | { state: 'failed'; message: string }

export interface MergeWatchDeps {
  gh: MergeGitHub
  load(): MergeRequest[]
  save(requests: MergeRequest[]): void
  /** The method chosen for a repo, once asked (state.json). */
  method(repo: string): MergeMethod | null
  setMethod(repo: string, method: MergeMethod): void
  /** The list changed: the card and chip show it. */
  changed(requests: MergeRequest[]): void
  /** A request ended (merged, cancelled, gave up): a notification, and the merged watch asks. */
  ended(request: MergeRequest): void
  /** Tells you once why GitHub can't be asked (gh signed out, say). */
  problem(problem: GhProblem, message: string): void
  /**
   * A check it waits for failed, newly (another check, or the same one on a new commit): main
   * tells a chat that has no checks notice of its own, with the window hidden (group B review).
   */
  failed?(request: MergeRequest): void
  now?(): number
  /** Waits between asks about a stack's merge; tests don't. */
  wait?(ms: number): Promise<void>
  /** Whether a request's folder is still there (a worktree can be removed while it waits). */
  exists?(folder: string): boolean
  /**
   * Update branch for a waiting merge (15.8b, core/folders/update-branch.ts through main): `may`
   * says when it's asked whether this one can (the chat's own worktree, no commit signing);
   * `update` rebases `branch` there onto the request's base and pushes it, rejecting with why not.
   * With `fix` (15.9b), its conflicts go to the chat's agent (conflict-fixer.ts), which can take
   * many minutes: the watch runs that one outside its pass.
   */
  updater?: {
    may(chatId: string, folder: string, branch: string): Promise<boolean>
    /**
     * `stillWanted` is asked just before the push: false (cancelled, or moved on, meanwhile) puts
     * the branch back and pushes nothing. A rejection with `later` set is a passing one (a reply
     * running there, the remote out of reach): tried again next pass.
     */
    update(
      request: MergeRequest,
      branch: string,
      stillWanted: () => boolean,
      fix: boolean,
      past?: { sha: string; pr: number },
    ): Promise<UpdateResult>
    /** Whether a chat working in `folder` can fix conflicts (ConflictFixer.chatFor). */
    fixes?(folder: string): Promise<boolean>
  }
}

/** What to do with a waiting request, from what GitHub says now (`judge`). */
export type Verdict =
  | {
      kind: 'wait'
      said: string
      checks: string[]
      head?: string
      missingSince?: number
      heldSince?: number
      lagSince?: number
      failed?: string[]
      /**
       * Still on its way to merging by itself (checks running, GitHub catching up), so ones asked
       * after it wait their turn. One waiting on a person (a fix, a review) doesn't hold them up.
       */
      holds: boolean
      /** Green, but GitHub wants it up to date with its base first: Update branch can (15.8b). */
      behind?: boolean
      /** Green, but it conflicts with its base: the chat's agent can fix them (15.9b). */
      dirty?: boolean
      /** Waiting on you, not on GitHub or CI: a fix, a review, an update, a draft (MergeRequest's `you`). */
      you?: true
    }
  | { kind: 'merge'; checks: string[] }
  | { kind: 'end'; status: 'merged' | 'cancelled' | 'gave-up'; said: string }

/** GitHub's words for "can merge": UNSTABLE is a check that isn't required failing. */
const CAN_MERGE = new Set(['CLEAN', 'UNSTABLE', 'HAS_HOOKS'])

/**
 * What a waiting request should do now. `required` is the base's required checks by name; with
 * none, every check that started has to pass. `ownPush` says whose the pull request's new head
 * is: the chat's own push moves the merge on to the new commit rather than cancelling it.
 */
export function judge(
  request: MergeRequest,
  pr: PullRequestState,
  checks: PullRequestCheck[],
  required: string[],
  ownPush: OwnPush,
  now: number,
): Verdict {
  if (pr.state === 'MERGED')
    return { kind: 'end', status: 'merged', said: `${mergedPrs(request)} merged into ${request.base} on GitHub.` }
  if (pr.state === 'CLOSED') return { kind: 'end', status: 'cancelled', said: `#${request.pr} was closed on GitHub.` }
  // The checks it waits for: the required ones, else every one that started.
  const names = required.length
    ? required
    : [...new Set(checks.filter((c) => c.bucket !== 'skipping').map((c) => c.name))]
  // GitHub still showing the commit pockagent just updated it from (15.8b): it catches up soon, or
  // never will (the push went somewhere else, or the old commit was pushed back).
  if (pr.head !== request.head && pr.head === request.updatedFrom) {
    if (now - (request.headAt ?? now) < UPDATE_SHOWN_MS)
      return { kind: 'wait', said: 'Waiting for GitHub to show the updated branch.', checks: names, holds: true }
    return {
      kind: 'end',
      status: 'gave-up',
      said: `GitHub still shows #${request.pr} as it was before pockagent updated it, so it stopped. Ask again to merge what’s there now.`,
    }
  }
  if (pr.head !== request.head) {
    const cancelled = (said: string): Verdict => ({ kind: 'end', status: 'cancelled', said })
    if (ownPush === 'unseen')
      return cancelled(
        `A new commit was pushed to it, and this folder’s copy of the repo doesn’t keep track of ${pr.branch} on GitHub, so pockagent can’t tell whether this chat pushed it. Ask again to merge the new one.`,
      )
    // Pushed twice, and GitHub still shows the first: it catches up in seconds.
    const lagSince = request.lagSince ?? now
    if (ownPush === 'ahead' && now - lagSince < PUSH_LAG_MS)
      return {
        kind: 'wait',
        said: 'Waiting for GitHub to catch up with this chat’s latest push.',
        checks: names,
        lagSince,
        holds: true,
      }
    if (ownPush !== 'pushed')
      return cancelled(
        'Someone else pushed to it, so it won’t merge a commit you haven’t seen go green. Ask again to merge the new one.',
      )
    // The chat's own push: the merge moves on to it, and judges it from the next pass, so the
    // commit merged is always the one judged.
    return {
      kind: 'wait',
      said: 'A new commit from this chat: waiting for its checks.',
      checks: names,
      head: pr.head,
      holds: true,
    }
  }
  // Green but held by GitHub: holds the line for a while, then lets the rest go by.
  const heldSince = request.heldSince ?? now
  const held = (said: string): Verdict => wait(said, { heldSince, holds: now - heldSince < HELD_MS })
  const wait = (said: string, extra: Partial<Extract<Verdict, { kind: 'wait' }>> = {}): Verdict => ({
    kind: 'wait',
    said,
    checks: names,
    holds: true,
    ...extra,
  })
  // Waiting on a person: the ones behind it in the line go first.
  const stuck = (said: string): Verdict => wait(said, { holds: false, you: true })
  if (pr.draft) return stuck('It’s a draft. Waiting until it’s ready for review.')
  const byName = new Map<string, PullRequestCheck[]>()
  for (const check of checks) byName.set(check.name, [...(byName.get(check.name) ?? []), check])
  const missing = names.filter((name) => !byName.has(name))
  // A cancelled check didn't pass, required or one that started.
  const failed = names.filter((name) => byName.get(name)?.some((c) => c.bucket === 'fail' || c.bucket === 'cancel'))
  const running = names.filter((name) => byName.get(name)?.some((c) => c.bucket === 'pending'))
  if (failed.length)
    return wait(`${namesList(failed)} failed. It merges once ${failed.length === 1 ? 'it passes' : 'they pass'}.`, {
      holds: false,
      failed,
      you: true,
    })
  // Conflicting, its pull_request checks never start (GitHub has no merge to run them on), so it
  // would wait for them for an hour: its agent fixes them first (15.9 review).
  if (request.fixes && pr.mergeState === 'DIRTY')
    return wait(`It conflicts with ${pr.base}. Fix the conflicts and push, and it merges once its checks pass.`, {
      holds: false,
      dirty: true,
      you: true,
    })
  if (missing.length) {
    // A new commit's checks can take a minute to be listed: counted from when first missed.
    const since = request.missingSince ?? now
    if (now - since >= MISSING_CHECK_MS)
      return {
        kind: 'end',
        status: 'gave-up',
        said: `${namesList(missing)} never started, so it gave up after an hour. Ask again once ${missing.length === 1 ? 'it runs' : 'they run'}.`,
      }
    return wait(`Waiting for ${namesList(missing)} to start.`, {
      missingSince: since,
      holds: now - since < MISSING_HOLD_MS,
    })
  }
  if (running.length) return wait(`Waiting for ${namesList(running)}.`)
  // Nothing required and nothing started: checks may not have been listed yet, so it waits a little.
  // Counted from the commit it merges: one the chat pushed since may not have checks listed yet.
  if (!names.length && now - (request.headAt ?? request.askedAt) < NO_CHECKS_WAIT_MS)
    return wait('Waiting to see if any checks start.')
  if (CAN_MERGE.has(pr.mergeState)) return { kind: 'merge', checks: names }
  switch (pr.mergeState) {
    case 'BEHIND':
      return wait(
        `Behind ${pr.base}: its rules want it up to date first. Update the branch and it merges once its checks pass.`,
        { holds: false, behind: true, you: true },
      )
    case 'DIRTY':
      return wait(`It conflicts with ${pr.base}. Fix the conflicts and push, and it merges once its checks pass.`, {
        holds: false,
        dirty: true,
        you: true,
      })
    case 'DRAFT':
      return stuck('It’s a draft. Waiting until it’s ready for review.')
    case 'BLOCKED':
      if (pr.review === 'REVIEW_REQUIRED') return stuck('Waiting for a review.')
      if (pr.review === 'CHANGES_REQUESTED') return stuck('A review asked for changes.')
      // Often GitHub catching up with checks that just passed; else another rule holds it.
      return held(
        'Its checks passed. Waiting for GitHub to let it merge (another rule, or a conversation to resolve, can hold it).',
      )
    default:
      return held('Waiting for GitHub to say whether it can merge.')
  }
}

export class MergeWatch {
  private running: Promise<void> | null = null
  private again: Promise<void> | null = null
  private readonly told = new Set<GhProblem>()
  /** Requests this run of the app is merging now: one saved as merging but not here was cut off. */
  private readonly claimed = new Set<string>()
  /**
   * Updates whose conflicts the chat's agent is fixing (15.9b), by request: minutes, so they run
   * outside the pass, which only waits on them, and the rest of the line still gets asked.
   */
  private readonly fixing = new Map<string, Promise<void>>()
  /** The app is quitting: a fix stopped by it leaves its request waiting, for the next launch. */
  private quitting = false

  constructor(private readonly deps: MergeWatchDeps) {}

  /**
   * Called as the app quits, before the replies stop: a fix that ends now ended because of the
   * quit, not the fix, so its request is left as it was, to update again at the next launch (final
   * review of 15.9b).
   */
  quit(): void {
    this.quitting = true
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  list(): MergeRequest[] {
    return this.deps.load()
  }

  /** Any request still going, so main's minute tick asks GitHub. */
  active(): boolean {
    return this.deps.load().some(mergeActive)
  }

  /**
   * Asks for `pr` to be merged once green: one request a pull request, so asking again while one
   * waits returns it. Its head now is what it merges. Rejects when GitHub can't be asked, or the
   * pull request isn't open.
   *
   * In a GitHub stack, it merges with the open ones below it, in one go. In a plain chain, the ones
   * below it are asked for too, and each merges after the one below. Every one that would merge
   * with it or first has to be in `agreed`, the ones the chip's label or the tool's earlier answer
   * named, else it's refused naming them, so nothing merges that the user wasn't told of: what's
   * below can change between the label and the click (group B review).
   */
  async request(
    chatId: string,
    folder: string,
    repo: string,
    pr: number,
    { agreed = [] }: { agreed?: number[] } = {},
  ): Promise<MergeRequest> {
    const waiting = (): MergeRequest | undefined =>
      this.deps.load().find((r) => r.repo === repo && r.pr === pr && mergeActive(r))
    const before = waiting()
    if (before) return before
    const view = await this.deps.gh.view(folder, repo, pr)
    if (!view.ok) throw new Error(`Couldn’t ask GitHub about #${pr}: ${view.message}`)
    if (view.value.state !== 'OPEN') throw new Error(`#${pr} is ${view.value.state.toLowerCase()} already.`)
    // Merging into another pull request's branch is never what's meant, so not knowing is a no.
    const below = await this.deps.gh.below(folder, repo, pr)
    if (!below.ok) throw new Error(`Couldn’t ask GitHub what’s below #${pr}: ${below.message}`)
    if (below.value.refused) throw new Error(below.value.refused)
    const { base, stack } = below.value
    const active = this.deps.load().filter((r) => r.repo === repo && mergeActive(r))
    // A stack's open layers all merge with it; a chain's ones already asked for aren't news.
    const along = below.value.below.filter((layer) => stack !== null || !active.some((r) => r.pr === layer.pr))
    if (along.some((layer) => !agreed.includes(layer.pr))) {
      const names = namesList(along.map((layer) => `#${layer.pr} (${layer.title})`))
      const those = along.length === 1 ? 'that one' : 'those'
      throw new BelowError(
        along.map((layer) => layer.pr),
        stack !== null
          ? `#${pr} is in a GitHub stack on ${names}, so merging it merges ${those} with it.`
          : `#${pr} is built on ${names}, so merging it merges ${those} first.`,
      )
    }
    const [methods, required] = await Promise.all([
      this.deps.method(repo) ? null : this.deps.gh.methods(folder, repo, base),
      this.deps.gh.required(folder, repo, base),
    ])
    const askMethod = methods?.ok && methods.value.allowed.length > 1 ? methods.value : undefined
    if (methods?.ok && methods.value.allowed.length === 1) this.deps.setMethod(repo, methods.value.allowed[0]!)
    const make = (layer: { pr: number; title: string; url: string; head: string }): MergeRequest => ({
      id: randomUUID(),
      chatId,
      folder,
      repo,
      pr: layer.pr,
      title: layer.title,
      url: layer.url,
      base,
      head: layer.head,
      askedAt: this.now(),
      status: 'waiting',
      said: 'Asking GitHub about its checks.',
      // The required ones, named from the start, so the card and the tool's reply say which.
      checks: required.ok ? required.value : [],
      ...(askMethod && { askMethod }),
    })
    const asked = make({ ...view.value, pr })
    // Updates its branch itself when it falls behind (15.8b): only on its own, into the base it
    // was asked for, from the chat's own worktree (main's `may`).
    // A chain's top restacks itself after the one below merges (15.10a), on its own from then: the
    // layers below were asked for from this chat's folder, which has the top's branch, so they
    // wait for a person.
    if (stack === null && (await this.deps.updater?.may(chatId, folder, view.value.branch))) {
      if (below.value.below.length) asked.restacks = true
      else asked.updates = true
      // And its conflicts go to the chat's agent (15.9b), when one is working there.
      if (await this.deps.updater?.fixes?.(folder)) asked.fixes = true
    }
    // Asked twice at once (the chip and the tool): the first one stands.
    const raced = waiting()
    if (raced) return raced
    const list = this.deps.load()
    const added: MergeRequest[] = []
    if (stack !== null) {
      asked.stack = { number: stack, below: below.value.below.map(({ pr, head, title }) => ({ pr, head, title })) }
    } else {
      // A plain chain: each one below is asked for too, unless it already is, and each waits on
      // the one below it.
      let after: number | undefined
      for (const layer of below.value.below) {
        if (!list.some((r) => r.repo === repo && r.pr === layer.pr && mergeActive(r)))
          added.push({ ...make(layer), addedFor: asked.id, ...(after && { after }) })
        after = layer.pr
      }
      if (after) asked.after = after
    }
    this.put([...list, ...added, asked])
    void this.run().catch(() => {})
    return asked
  }

  /**
   * Cancel on the card, chip or tool: it stops waiting, and says so. Refused once GitHub's been
   * asked to merge, which can't be taken back. A chain goes with it: the ones above it, which
   * can't merge without it, and the ones below that were asked for along with it.
   */
  cancel(id: string): MergeRequest[] {
    const request = this.deps.load().find((r) => r.id === id)
    if (!request || !mergeActive(request)) return []
    if (request.status === 'merging')
      throw new Error(`GitHub is merging ${mergedPrs(request)} now, so it can’t be stopped.`)
    // The queue merges it whatever pockagent says: taking it out is GitHub's to do.
    if (request.status === 'queued')
      throw new Error(`#${request.pr} is in the merge queue, which merges it. Take it out on GitHub to stop it.`)
    const before = new Set(
      this.deps
        .load()
        .filter(mergeActive)
        .map((r) => r.id),
    )
    this.end(
      id,
      'cancelled',
      request.jobLost
        ? `Cancelled. GitHub may still finish the merge it started earlier: look at #${request.pr} on GitHub.`
        : 'Cancelled. It won’t merge unless you ask again.',
      true,
    )
    // What went with it: the chain above, and the ones it asked for.
    return this.deps.load().filter((r) => before.has(r.id) && r.status === 'cancelled')
  }

  /** The method picked on the card, kept for the repo so it isn't asked again. */
  setMethod(id: string, method: MergeMethod): void {
    const request = this.deps.load().find((r) => r.id === id)
    if (!request) return
    this.deps.setMethod(request.repo, method)
    this.put(this.deps.load().map((r) => (r.repo === request.repo && r.askMethod ? withoutAsk(r) : r)))
    void this.run().catch(() => {})
  }

  /**
   * The window showed, the Mac woke, the minute's tick, or one was asked for: asks about every
   * waiting request. Called while a pass runs, it runs once more after it, so a request asked for
   * meanwhile isn't left for the next minute.
   */
  run(): Promise<void> {
    if (this.running) {
      // After a pass that failed too: else `again` would stay that failure, and none would follow.
      const next = (): Promise<void> => {
        this.again = null
        return this.run()
      }
      this.again ??= this.running.then(next, next)
      return this.again
    }
    this.running = this.pass().finally(() => (this.running = null))
    return this.running
  }

  /** Every minute from main: asks only while a request waits. */
  async tick(): Promise<void> {
    if (this.active()) await this.run()
  }

  private async pass(): Promise<void> {
    const now = this.now()
    // Merging when the app stopped (quit, crash) with no job of GitHub's to ask about: judged again,
    // which ends it merged if it did, or merges it if it didn't.
    const cut = this.deps.load().filter((r) => r.status === 'merging' && !r.job && !this.claimed.has(r.id))
    for (const r of cut)
      this.update(r.id, { status: 'waiting', said: 'Checking whether it merged before pockagent stopped.' })
    // Ended ones are kept a while for the transcript's line.
    const kept = this.deps.load().filter((r) => mergeActive(r) || now - (r.finishedAt ?? now) < ENDED_KEPT_MS)
    if (kept.length !== this.deps.load().length) this.put(kept)
    // A line for each branch merged into, in the order asked.
    const lines = new Map<string, MergeRequest[]>()
    for (const request of kept.filter(mergeActive)) {
      const key = `${request.repo}#${request.base}`
      lines.set(key, [...(lines.get(key) ?? []), request])
    }
    for (const line of lines.values()) {
      const ahead: MergeRequest[] = []
      for (const request of line) {
        let turn: Turn = 'free'
        try {
          turn = await this.step(request, ahead)
        } catch (error) {
          // One request's failure is its own: the rest are still asked.
          this.update(request.id, { said: `Couldn’t ask GitHub: ${(error as Error).message}`, you: request.you })
        }
        // The branch just moved: the rest are judged against it from the next pass.
        if (turn === 'moved') break
        if (turn === 'holds') ahead.push(request)
      }
    }
  }

  /**
   * Asks GitHub about one request and does what it says. `ahead` are the ones before it in its
   * line still on their way to merging: while there are any, it waits its turn.
   */
  private async step(request: MergeRequest, ahead: MergeRequest[]): Promise<Turn> {
    const gh = this.deps.gh
    const place = ahead.length ? { position: ahead.length + 1, after: ahead.at(-1)!.pr } : undefined
    if (!(this.deps.exists ?? existsSync)(request.folder)) {
      this.end(
        request.id,
        'gave-up',
        `Its folder went (${request.folder}), so it stopped. Ask again from the project to merge it.`,
      )
      return 'free'
    }
    // Its update's conflicts are being fixed: first in line, it holds it till the push.
    if (this.fixing.has(request.id)) return 'holds'
    // As it is now, not as the pass found it: a fix that ended since has said what came of it, and
    // judged from the old copy it would start again, or take its push for the chat's (15.9 review).
    const now = this.deps.load().find((r) => r.id === request.id)
    if (!now || !mergeActive(now)) return 'free'
    request = now
    const view = await gh.view(request.folder, request.repo, request.pr)
    if (!view.ok) return this.cantAsk(request, view)
    if (request.status === 'queued') {
      if (view.value.state === 'MERGED') this.end(request.id, 'merged', `Merged #${request.pr} into ${request.base}.`)
      else if (view.value.state === 'CLOSED') this.end(request.id, 'cancelled', `#${request.pr} was closed on GitHub.`)
      else {
        // Taken out of the queue (a check there failed, or someone did): asking again would only
        // put it back, so it says so and stops.
        const queued = await gh.inQueue(request.folder, request.repo, request.pr)
        if (queued.ok && !queued.value)
          this.end(request.id, 'gave-up', 'It left the merge queue without merging. Ask again once it can merge.')
      }
      return 'free'
    }
    if (request.job) return this.stackMerging(request, request.job, view.value)
    if (request.after) {
      const chain = await this.afterBelow(request, request.after, view.value, !ahead.length)
      if (chain) return chain
    }
    // Its base changed on GitHub since it was asked: merging now would go somewhere else. A stack's
    // top goes into the layer below, so its base is checked in `layersFirst`, from the stack's bottom.
    if (!request.stack && view.value.base !== request.base) {
      this.end(
        request.id,
        'cancelled',
        `Its base changed to ${view.value.base} on GitHub, so it won’t merge into ${request.base}. Ask again to merge it into ${view.value.base}.`,
      )
      return 'free'
    }
    const moved = view.value.head !== request.head
    const [checks, required, ownPush] = await Promise.all([
      gh.checks(request.folder, request.repo, request.pr),
      gh.required(request.folder, request.repo, request.base),
      moved ? gh.pushedFrom(request.folder, view.value.branch, view.value.head) : ('not' as const),
    ])
    if (!checks.ok) return this.cantAsk(request, checks)
    // Rules it can't read may be short a required check that hasn't started: it waits a minute,
    // rather than merge without it (an admin's merge goes past the branch's rules).
    if (!required.ok) return this.cantAsk(request, required)
    const names = required.value
    let verdict = judge(request, view.value, checks.value, names, ownPush, this.now())
    // Behind its base or conflicting with it, first in its line, and asked from the chat's own
    // worktree: pockagent updates the branch, as the card said it would, the chat's agent fixing
    // any conflicts (15.9b), and the merge moves on to the new commit.
    // A chain's top that restacks (15.10a) is on its own once the one below has merged.
    const updates = request.updates || request.restacks
    if (verdict.kind === 'wait' && (verdict.behind || verdict.dirty) && updates && !ahead.length) {
      if (request.updateStopped) verdict = { ...verdict, said: request.updateStopped }
      else if (request.fixes)
        return this.fixInBackground(request, view.value.branch, verdict.checks, verdict.dirty ? 'conflicts' : 'behind')
      else if (verdict.behind) return this.updateBranch(request, view.value.branch, verdict.checks)
    }
    // The top's ready: the layers below have to be too.
    if (verdict.kind === 'merge' && request.stack) verdict = (await this.layersFirst(request, names)) ?? verdict
    if (verdict.kind === 'end') {
      this.end(request.id, verdict.status, verdict.said)
      return 'free'
    }
    if (verdict.kind === 'wait') {
      const failedBefore = this.deps.load().find((r) => r.id === request.id)?.failed ?? []
      // A check that's started again isn't missing any more.
      this.update(request.id, {
        said: verdict.said,
        checks: verdict.checks,
        missingSince: verdict.missingSince,
        heldSince: verdict.heldSince,
        lagSince: verdict.lagSince,
        failed: verdict.failed,
        you: verdict.you,
        place: verdict.holds ? place : undefined,
        // The chat's own new commit: why updating stopped (a conflict since fixed, say) no longer
        // holds, so it may update again, afresh (15.8 review).
        ...(verdict.head && { head: verdict.head, headAt: this.now(), updateStopped: undefined, updated: undefined }),
      })
      // Told once a set of failures: a failure on top of the last ones, or after a pass.
      const news = verdict.failed?.some((name) => !failedBefore.includes(name))
      const now = this.deps.load().find((r) => r.id === request.id)
      if (news && now && mergeActive(now)) this.deps.failed?.(now)
      return verdict.holds ? 'holds' : 'free'
    }
    if (place) {
      this.update(request.id, { checks: verdict.checks, said: `${passed(request)} Waiting its turn.`, place })
      return 'holds'
    }
    const method = this.deps.method(request.repo)
    if (!method) {
      const methods = await gh.methods(request.folder, request.repo, request.base)
      if (methods.ok && methods.value.allowed.length === 1) this.deps.setMethod(request.repo, methods.value.allowed[0]!)
      else {
        this.update(request.id, {
          checks: verdict.checks,
          said: `${passed(request)} Pick how to merge ${request.stack ? 'them' : 'it'}.`,
          you: true,
          place: undefined,
          ...(methods.ok && { askMethod: methods.value }),
        })
        return 'holds'
      }
    }
    const how = this.deps.method(request.repo)!
    // Cancelled, or moved on to a new commit, while GitHub was asked: then it doesn't merge.
    if (!this.claim(request)) return 'free'
    this.update(request.id, { checks: verdict.checks, said: `${passed(request)} Merging.`, place: undefined })
    try {
      if (request.stack) return await this.mergeStack(request, how)
      return await this.merge(request, how)
    } finally {
      this.claimed.delete(request.id)
    }
  }

  /**
   * Updates a waiting request's branch onto its base (15.8b) and moves the merge on to the commit
   * pushed, judged from the next pass. A conflict goes to the chat's agent (`fixInBackground`); a
   * refusal stops it trying, saying why; so do MAX_UPDATES tries (a base that keeps moving, GitHub
   * saying behind when it isn't, a remote out of reach). A passing refusal (a reply running in the
   * folder) waits for the next pass, uncounted.
   */
  private async updateBranch(
    request: MergeRequest,
    branch: string,
    checks: string[],
    past?: { sha: string; pr: number },
  ): Promise<Turn> {
    const tries = (request.updated ?? 0) + 1
    const base = request.base
    const why = past ? `#${past.pr} below it merged` : `Behind ${base}`
    if (tries > MAX_UPDATES) return this.stopUpdating(request, checks, this.tooMany(why, base))
    const doing = past ? `restacking the branch onto ${base}` : 'updating the branch'
    this.update(request.id, { checks, said: `${why}: ${doing}.`, place: undefined })
    let result: UpdateResult
    try {
      result = await this.deps.updater!.update(request, branch, () => !this.gone(request), false, past)
    } catch (error) {
      return this.refused(request, checks, tries, why, error as Error)
    }
    if (this.gone(request)) return 'free'
    return this.settle(request, checks, tries, why, result)
  }

  /**
   * Updates the branch, behind its base or conflicting with it, with any conflicts going to the
   * chat's agent (15.9b): a job outside the pass, as the agent's rounds take minutes. Meanwhile the
   * request holds its place, first in its line; the job ends as `updateBranch` would, from what the
   * update says. Quitting meanwhile leaves it waiting (`quit`), the rebase put back as the app goes,
   * or else at the next launch (ConflictFixer.recover).
   */
  private fixInBackground(
    request: MergeRequest,
    branch: string,
    checks: string[],
    kind: 'behind' | 'conflicts' | 'restack',
    past?: { sha: string; pr: number },
  ): Turn {
    const base = request.base
    const tries = (request.updated ?? 0) + 1
    const why =
      kind === 'behind'
        ? `Behind ${base}`
        : kind === 'restack'
          ? `#${past!.pr} below it merged`
          : `It conflicts with ${base}`
    if (tries > MAX_UPDATES) return this.stopUpdating(request, checks, this.tooMany(why, base))
    this.update(request.id, {
      checks,
      said:
        kind === 'behind'
          ? `${why}: updating the branch, the chat fixing any conflicts.`
          : kind === 'restack'
            ? `${why}: restacking the branch onto ${base}, the chat fixing any conflicts.`
            : `${why}: the chat is fixing the conflicts, then it updates the branch.`,
      place: undefined,
    })
    const job = this.deps
      .updater!.update(request, branch, () => !this.gone(request), true, past)
      .then(
        (result) => {
          if (this.quitting || this.gone(request)) return
          if (result.state === 'conflicts')
            this.stopUpdating(
              request,
              checks,
              result.stopped
                ? `${why}, and the chat’s fix stopped: ${result.stopped} The branch is back as it was. Fix them and push, and it merges once its checks pass.`
                : this.conflicts(why, result.files),
            )
          else this.settle(request, checks, tries, why, result)
        },
        (error: Error) => void (this.quitting || this.refused(request, checks, tries, why, error)),
      )
      .catch(() => {})
      .finally(() => this.fixing.delete(request.id))
    this.fixing.set(request.id, job)
    return 'holds'
  }

  /** Cancelled, or moved on to another commit, while it updated. */
  private gone(request: MergeRequest): boolean {
    const now = this.deps.load().find((r) => r.id === request.id)
    return !now || now.status !== 'waiting' || now.head !== request.head
  }

  private tooMany(why: string, base: string): string {
    return `${why} again after ${MAX_UPDATES} updates. Update the branch once ${base} settles.`
  }

  private conflicts(why: string, files: string[]): string {
    return `${why}, and updating it conflicts in ${namesList(files.slice(0, 3))}${files.length > 3 ? ` and ${files.length - 3} more` : ''}. Fix them and push, and it merges once its checks pass.`
  }

  /** It stops updating the branch itself, saying `why`, till the chat's own next commit. */
  private stopUpdating(request: MergeRequest, checks: string[], why: string): Turn {
    this.update(request.id, { checks, said: why, updateStopped: why, you: true, place: undefined })
    return 'free'
  }

  /** An update that rejected: not now (tried next pass), or not at all. */
  private refused(request: MergeRequest, checks: string[], tries: number, why: string, error: Error): Turn {
    if (this.gone(request)) return 'free'
    const { message, later, counts } = error as Error & { later?: boolean; counts?: boolean }
    // Not now (a reply running there, the remote out of reach): next pass, not for good.
    if (later) {
      this.update(request.id, {
        said: `${why}. It updates the branch once it can: ${message}`,
        ...(counts && { updated: tries }),
      })
      return 'free'
    }
    return this.stopUpdating(request, checks, `${why}, and pockagent couldn’t update it: ${message}`)
  }

  /** What an update that didn't conflict (or whose conflicts were fixed) means for the merge. */
  private settle(request: MergeRequest, checks: string[], tries: number, why: string, result: UpdateResult): Turn {
    const base = request.base
    if (result.state === 'conflicts') return this.stopUpdating(request, checks, this.conflicts(why, result.files))
    if (result.state === 'current') {
      // GitHub hasn't caught up with the base it has: asked again next pass.
      this.update(request.id, {
        updated: tries,
        said: `${why} on GitHub, though it has ${base}’s latest here.`,
      })
      return 'free'
    }
    const { done } = result
    if (!done.pushed && done.putBack) {
      // Nothing changed anywhere: tried again next pass, counted.
      this.update(request.id, {
        updated: tries,
        said: `${why}. Its update didn’t push (${done.pushError ?? 'GitHub refused it'}), so the branch is back as it was.`,
      })
      return 'free'
    }
    if (!done.pushed)
      return this.stopUpdating(
        request,
        checks,
        `Updated the branch onto ${base}’s latest, but the push failed: ${done.pushError ?? 'it isn’t on GitHub'}`,
      )
    this.update(request.id, {
      updated: tries,
      updatedFrom: request.head,
      head: done.after,
      headAt: this.now(),
      said: `${done.fixed ? 'The chat fixed the conflicts. ' : ''}${done.past ? `Restacked the branch onto ${base}’s latest, leaving out #${done.past.pr}’s commits,` : `Updated the branch onto ${base}’s latest`} and pushed it. Waiting for its checks.`,
      failed: undefined,
      missingSince: undefined,
      heldSince: undefined,
      // Restacked: on its own from here, judged as any other (GitHub showing the old commit a
      // moment longer included), and the card stops saying it will.
      ...(done.past && { after: undefined }),
    })
    return 'holds'
  }

  /** GitHub's REST merge of the commit judged, and what came of it. */
  private async merge(request: MergeRequest, how: MergeMethod): Promise<Turn> {
    const merged = await this.deps.gh.merge(request.folder, request.repo, request.pr, request.head, how)
    if (!merged.ok) {
      // Next minute it looks again: a push since shows as a new head, a rule as a new reason.
      // Meanwhile the ones behind it go by: GitHub refusing may well need a person.
      this.update(request.id, { status: 'waiting', said: `GitHub didn’t merge it: ${merged.message}`, you: true })
      return 'free'
    }
    if (merged.value === 'queued') {
      this.update(request.id, { status: 'queued', said: 'In the merge queue, which merges it when its turn comes.' })
      return 'moved'
    }
    this.end(request.id, 'merged', `Merged #${request.pr} into ${request.base}.`)
    return 'moved'
  }

  /**
   * Marks it merging, in one go with checking it's still the request judged: not cancelled, nor
   * moved on to another commit, while GitHub was asked. False when it isn't.
   */
  private claim(judged: MergeRequest): boolean {
    const list = this.deps.load()
    const now = list.find((r) => r.id === judged.id)
    if (!now || now.status !== 'waiting' || now.head !== judged.head) return false
    this.claimed.add(judged.id)
    this.put(list.map((r) => (r.id === judged.id ? { ...now, status: 'merging' as const } : r)))
    return true
  }

  /**
   * A GitHub stack's layers below the one asked: each has to be as ready as the one asked, judged
   * the same way, before GitHub merges them together. Null when they all are. One merged on its
   * own since drops out; one closed, pushed to by someone else, or added below since, ends the
   * request: GitHub merges every layer below, so each has to be one that was judged.
   */
  private async layersFirst(request: MergeRequest, required: string[]): Promise<Verdict | null> {
    const gh = this.deps.gh
    const below = request.stack!.below
    const now = await gh.below(request.folder, request.repo, request.pr)
    if (!now.ok)
      return { kind: 'wait', said: `Couldn’t ask GitHub about the stack: ${now.message}`, checks: [], holds: true }
    // The stack's bottom moved onto another branch: GitHub would merge it all there.
    if (now.value.base !== request.base)
      return {
        kind: 'end',
        status: 'cancelled',
        said: `The stack’s base changed to ${now.value.base} on GitHub, so it won’t merge into ${request.base}. Ask again to merge it into ${now.value.base}.`,
      }
    const added = now.value.below.filter((layer) => !below.some((was) => was.pr === layer.pr))
    if (added.length)
      return {
        kind: 'end',
        status: 'cancelled',
        said: `The stack changed: ${namesList(added.map((layer) => `#${layer.pr}`))} joined below it since you asked. Ask again to merge the stack as it is now.`,
      }
    const answers = await Promise.all(
      below.map((layer) =>
        Promise.all([
          gh.view(request.folder, request.repo, layer.pr),
          gh.checks(request.folder, request.repo, layer.pr),
        ]),
      ),
    )
    const left: MergeLayer[] = []
    let first: Verdict | null = null
    for (const [index, layer] of below.entries()) {
      const [view, checks] = answers[index]!
      if (view.ok && view.value.state === 'MERGED') continue
      left.push(layer)
      if (first) continue
      if (!view.ok || !checks.ok) {
        const { message } = !view.ok ? view : (checks as Extract<typeof checks, { ok: false }>)
        first = { kind: 'wait', said: `Couldn’t ask GitHub about #${layer.pr}: ${message}`, checks: [], holds: true }
        continue
      }
      // The chat's folder has the top one checked out, so any push to a layer below is someone else's.
      const layerRequest = { ...request, pr: layer.pr, head: layer.head, stack: undefined }
      const verdict = judge(layerRequest, view.value, checks.value, required, 'not', this.now())
      // Fix it fixes the chat's own branch, so a layer's failure isn't offered as one.
      if (verdict.kind === 'wait')
        first = { ...verdict, said: `#${layer.pr}, below it: ${verdict.said}`, failed: undefined }
      else if (verdict.kind === 'end') first = { ...verdict, said: `#${layer.pr}, below it: ${verdict.said}` }
    }
    if (left.length !== below.length) this.update(request.id, { stack: { ...request.stack!, below: left } })
    return first
  }

  /** Starts GitHub's merge of a stack, then asks how it's going for a little while. */
  private async mergeStack(request: MergeRequest, method: MergeMethod): Promise<Turn> {
    const gh = this.deps.gh
    const started = await gh.mergeStack(request.folder, request.repo, request.pr, request.head, method)
    if (!started.ok) {
      // As for one pull request: GitHub refusing may well need a person, so the rest go by.
      this.update(request.id, { status: 'waiting', said: `GitHub didn’t merge them: ${started.message}`, you: true })
      return 'free'
    }
    this.stackSaid(request, started.value)
    // Usually done in seconds: asked a few times now, else again on the next pass.
    const wait = this.deps.wait ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)))
    for (let ask = 0; ask < 10 && started.value.state === 'running'; ask++) {
      const job = this.deps.load().find((r) => r.id === request.id)?.job
      if (!job) break
      await wait(3000)
      const view = await gh.view(request.folder, request.repo, request.pr)
      if (!view.ok) break
      if ((await this.stackMerging(request, job, view.value)) !== 'holds') break
    }
    // Started: merging, merged, or failed part way, so the branch may have moved and the line
    // waits a pass, whatever the job says now.
    return 'moved'
  }

  /** A stack GitHub is merging: done when its job says so, or the pull request shows merged. */
  private async stackMerging(request: MergeRequest, job: string, view: PullRequestState): Promise<Turn> {
    if (view.state === 'MERGED') return this.stackSaid(request, { state: 'done' })
    const answer = await this.deps.gh.stackJob(request.folder, request.repo, request.pr, job)
    if (!answer.ok) {
      const now = this.deps.load().find((r) => r.id === request.id)
      const since = now?.jobLostSince ?? this.now()
      // A 404 for a job GitHub's only just started may be it catching up: it counts after a minute.
      const gone = /\b404\b|not found/i.test(answer.message) && this.now() - (now?.jobAt ?? 0) >= JOB_404_AFTER_MS
      if (gone || this.now() - since >= JOB_LOST_MS) {
        this.update(request.id, {
          status: 'waiting',
          job: undefined,
          jobAt: undefined,
          jobLostSince: undefined,
          jobLost: true,
          said: 'GitHub can’t say how its merge went, so it looks again: merged if it did, else waiting as before.',
        })
        return 'free'
      }
      this.update(request.id, { jobLostSince: since })
      return this.cantAsk(request, answer)
    }
    return this.stackSaid(request, answer.value)
  }

  /** What GitHub said about a stack's merge, on the card. */
  private stackSaid(request: MergeRequest, answer: StackJob): Turn {
    switch (answer.state) {
      case 'done':
        this.end(request.id, 'merged', `Merged ${mergedPrs(request)} into ${request.base}.`)
        return 'moved'
      case 'queued':
        this.update(request.id, {
          status: 'queued',
          job: undefined,
          said: 'In the merge queue, which merges it when its turn comes.',
        })
        return 'moved'
      case 'failed':
        // Judged again from the next pass, which says what's in the way if it still is. It may
        // need a person, so the rest of the line goes by meanwhile.
        this.update(request.id, {
          status: 'waiting',
          job: undefined,
          jobAt: undefined,
          jobLostSince: undefined,
          said: `GitHub didn’t merge them: ${answer.message}`,
          you: true,
        })
        return 'free'
      case 'running': {
        const jobAt = this.deps.load().find((r) => r.id === request.id)?.jobAt ?? this.now()
        this.update(request.id, { job: answer.job, jobAt, jobLostSince: undefined, said: 'GitHub is merging them.' })
        return 'holds'
      }
    }
  }

  /**
   * A plain chain's next one up: it waits for the one below to merge, for GitHub to move it onto
   * the branch below that, and, after a squash or rebase, for a restack (15.10a): its own, when it
   * `restacks` (first in its line), else one by hand. Null once it's on its own, judged like any
   * other: once its commit on GitHub no longer has the old commits below, whoever restacked it.
   */
  private async afterBelow(
    request: MergeRequest,
    after: number,
    view: PullRequestState,
    first: boolean,
  ): Promise<Turn | null> {
    const gh = this.deps.gh
    const below = await gh.view(request.folder, request.repo, after)
    if (!below.ok) return this.cantAsk(request, below)
    // `you` when it waits on a person (a restack by hand), not on GitHub or the one below.
    const wait = (said: string, you?: true): Turn => {
      this.update(request.id, { said, you, place: undefined })
      return 'free'
    }
    if (below.value.state === 'OPEN') return wait(`Waiting for #${after}, below it, to merge first.`)
    if (below.value.state === 'CLOSED') {
      this.end(request.id, 'cancelled', `#${after}, below it, was closed, so it won’t merge.`)
      return 'free'
    }
    if (view.base !== request.base)
      return wait(
        `#${after} has merged. Waiting for GitHub to move it onto ${request.base}, which it does when #${after}’s branch is deleted.`,
      )
    const contains = await gh.contains(request.folder, request.repo, request.base, below.value.head)
    if (!contains.ok) return this.cantAsk(request, contains)
    if (!contains.value) {
      const base = request.base
      const from = await gh.restackFrom(request.folder, request.repo, after, view.head, base)
      if (!from.ok) return this.cantAsk(request, from)
      const old = `#${after} was squashed or rebased into ${base}, so this branch still has its old commits`
      if ('refused' in from.value) return wait(`${old}, and pockagent can’t restack it: ${from.value.refused}`, true)
      if ('past' in from.value) {
        const byHand = `${old}. Restack it (Restack onto ${base}, in its pull request chip) and it merges once its checks pass.`
        if (!request.restacks) return wait(byHand, true)
        if (request.updateStopped) return wait(request.updateStopped, true)
        if (view.head !== request.head) {
          // The chat's own commits since it was asked, pushed while the one below waited: those
          // are what it merges now, as `judge` would take them (group B review); anyone else's, a
          // person restacks.
          const own = await gh.pushedFrom(request.folder, view.branch, view.head)
          if (own !== 'pushed') return wait(byHand, true)
          this.update(request.id, { head: view.head, headAt: this.now() })
          request = { ...request, head: view.head }
        }
        if (!first) return wait(`#${after} has merged. It restacks onto ${base} once the ones ahead of it merge.`)
        const past = { sha: from.value.past, pr: after }
        return request.fixes
          ? this.fixInBackground(request, view.branch, request.checks, 'restack', past)
          : this.updateBranch(request, view.branch, request.checks, past)
      }
    }
    this.update(request.id, { after: undefined })
    return null
  }

  private cantAsk(request: MergeRequest, answer: Extract<GhAnswer<unknown>, { ok: false }>): Turn {
    if (answer.problem === 'signed-out' || answer.problem === 'no-gh') {
      if (!this.told.has(answer.problem)) this.deps.problem(answer.problem, answer.message)
      this.told.add(answer.problem)
    }
    // Offline, slow: it keeps waiting, and says why. Waiting on you before, it still is.
    this.update(request.id, {
      said: `Couldn’t ask GitHub (${answer.message}). It tries again in a minute.`,
      you: request.you,
    })
    return 'free'
  }

  /**
   * Ends a request. One that won't merge takes the chain above it along, since they can't merge
   * before it; cancelled by you (`asked`), also the ones below that were asked for with it.
   */
  private end(id: string, status: 'merged' | 'cancelled' | 'gave-up', said: string, asked = false): void {
    const request = this.deps.load().find((r) => r.id === id)
    if (!request || !mergeActive(request)) return
    const ended: MergeRequest = { ...withoutAsk(request), status, said, finishedAt: this.now() }
    this.put(this.deps.load().map((r) => (r.id === id ? ended : r)))
    this.deps.ended(ended)
    if (status === 'merged') return
    for (const r of this.deps.load()) {
      if (!mergeActive(r) || r.repo !== request.repo || r.status !== 'waiting') continue
      if (r.after === request.pr)
        this.end(r.id, 'cancelled', `#${request.pr}, below it, won’t merge, so it won’t either.`)
      else if (asked && r.addedFor === id)
        this.end(r.id, 'cancelled', `Cancelled with #${request.pr}, which asked for it.`, true)
    }
  }

  private update(id: string, change: Partial<MergeRequest>): void {
    const list = this.deps.load()
    const at = list.find((r) => r.id === id)
    // Cancelled while GitHub was asked: the answer is too late to matter.
    if (!at || !mergeActive(at)) return
    // What it waits on goes with what it says: a new sentence that doesn't say it waits on you
    // (merging, its turn, updating the branch) means it doesn't.
    const next = { ...at, ...('said' in change && !('you' in change) && { you: undefined }), ...change }
    for (const key of Object.keys(next) as (keyof MergeRequest)[]) if (next[key] === undefined) delete next[key]
    if (JSON.stringify(next) === JSON.stringify(at)) return
    this.put(list.map((r) => (r.id === id ? next : r)))
  }

  private put(list: MergeRequest[]): void {
    this.deps.save(list)
    this.deps.changed(list)
  }
}

/**
 * What a request means for the ones after it in its line: `holds` on its way to merging, so they
 * wait their turn; `free` waiting on a person or ended; `moved` merged, or merging, just now.
 */
type Turn = 'holds' | 'free' | 'moved'

const passed = (request: MergeRequest): string => (request.stack ? 'Their checks passed.' : 'Its checks passed.')

/**
 * A pull request with others below that would merge first or with it, and they weren't all
 * agreed to: what to tell the user, and their numbers.
 */
export class BelowError extends Error {
  constructor(
    readonly below: number[],
    message: string,
  ) {
    super(message)
  }
}

const withoutAsk = (request: MergeRequest): MergeRequest => {
  const rest = { ...request }
  delete rest.askMethod
  return rest
}
