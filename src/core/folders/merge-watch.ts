import { randomUUID } from 'node:crypto'
import type { PullRequestCheck } from '@shared/github'
import { mergeActive, namesList, type MergeMethod, type MergeRequest } from '@shared/merges'
import type { GhAnswer, GhProblem } from '@shared/settled'

/**
 * Merge when green (15.6). A chat asks for its pull request to be merged once the checks that count
 * pass; this watches every such request, asking GitHub every minute while one waits, and merges
 * the commit that went green through GitHub's REST API, with its `sha`, so a newer push can't slip
 * in. It isn't GitHub's auto-merge (Liam: off on pockagent's own repo, and bad with stacks), so it
 * only runs while pockagent does, and picks up again after a restart from what state.json keeps.
 */

/** How often main calls `tick`. */
export const MERGE_WATCH_TICK_MS = 60_000
/** A required check listed but never started: given up on after this long, rather than for ever. */
export const MISSING_CHECK_MS = 60 * 60_000
/** With nothing required and nothing started, how long to wait for checks to appear before merging. */
export const NO_CHECKS_WAIT_MS = 2 * 60_000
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
  base: string
  title: string
  url: string
}

/** What merging said: merged, or added to the merge queue, which merges it later. */
export type MergeDone = 'merged' | 'queued'

/** GitHub, through `gh` (core/folders/merge-github.ts), so tests can stand in for it. */
export interface MergeGitHub {
  view(folder: string, pr: number): Promise<GhAnswer<PullRequestState>>
  checks(folder: string, pr: number): Promise<GhAnswer<PullRequestCheck[]>>
  /** The checks the base branch's rules require, by name. */
  required(folder: string, repo: string, base: string): Promise<GhAnswer<string[]>>
  /** The methods the repo allows into `base` (its settings, then its rules), and the one you last used. */
  methods(
    folder: string,
    repo: string,
    base: string,
  ): Promise<GhAnswer<{ allowed: MergeMethod[]; preferred: MergeMethod | null }>>
  merge(folder: string, repo: string, pr: number, sha: string, method: MergeMethod): Promise<GhAnswer<MergeDone>>
  /** The commit checked out in `folder`, to tell the chat's own push from someone else's. */
  localHead(folder: string): Promise<string | null>
}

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
  now?(): number
}

/** What to do with a waiting request, from what GitHub says now (`judge`). */
export type Verdict =
  | { kind: 'wait'; said: string; checks: string[]; head?: string; missingSince?: number }
  | { kind: 'merge'; checks: string[] }
  | { kind: 'end'; status: 'merged' | 'cancelled' | 'gave-up'; said: string }

/** GitHub's words for "can merge": UNSTABLE is a check that isn't required failing. */
const CAN_MERGE = new Set(['CLEAN', 'UNSTABLE', 'HAS_HOOKS'])

/**
 * What a waiting request should do now. `required` is the base's required checks by name; with
 * none, every check that started has to pass. `localHead` is the commit in the chat's folder, so a
 * push from the chat itself moves the merge on to the new commit rather than cancelling it.
 */
export function judge(
  request: MergeRequest,
  pr: PullRequestState,
  checks: PullRequestCheck[],
  required: string[],
  localHead: string | null,
  now: number,
): Verdict {
  if (pr.state === 'MERGED')
    return { kind: 'end', status: 'merged', said: `#${request.pr} was merged into ${pr.base} on GitHub.` }
  if (pr.state === 'CLOSED') return { kind: 'end', status: 'cancelled', said: `#${request.pr} was closed on GitHub.` }
  // The checks it waits for: the required ones, else every one that started.
  const names = required.length
    ? required
    : [...new Set(checks.filter((c) => c.bucket !== 'skipping').map((c) => c.name))]
  if (pr.head !== request.head) {
    if (localHead !== pr.head)
      return {
        kind: 'end',
        status: 'cancelled',
        said: 'Someone else pushed to it, so it won’t merge a commit you haven’t seen go green. Ask again to merge the new one.',
      }
    // The chat's own push: the merge moves on to it, and judges it from the next pass, so the
    // commit merged is always the one judged.
    return { kind: 'wait', said: 'A new commit from this chat: waiting for its checks.', checks: names, head: pr.head }
  }
  const wait = (said: string, extra: Partial<Extract<Verdict, { kind: 'wait' }>> = {}): Verdict => ({
    kind: 'wait',
    said,
    checks: names,
    ...extra,
  })
  if (pr.draft) return wait('It’s a draft. Waiting until it’s ready for review.')
  const byName = new Map<string, PullRequestCheck[]>()
  for (const check of checks) byName.set(check.name, [...(byName.get(check.name) ?? []), check])
  const missing = names.filter((name) => !byName.has(name))
  const failed = names.filter((name) =>
    byName.get(name)?.some((c) => c.bucket === 'fail' || (required.length > 0 && c.bucket === 'cancel')),
  )
  const running = names.filter((name) => byName.get(name)?.some((c) => c.bucket === 'pending'))
  if (failed.length)
    return wait(`${namesList(failed)} failed. It merges once ${failed.length === 1 ? 'it passes' : 'they pass'}.`)
  if (missing.length) {
    // A new commit's checks can take a minute to be listed: counted from when first missed.
    const since = request.missingSince ?? now
    if (now - since >= MISSING_CHECK_MS)
      return {
        kind: 'end',
        status: 'gave-up',
        said: `${namesList(missing)} never started, so it gave up after an hour. Ask again once ${missing.length === 1 ? 'it runs' : 'they run'}.`,
      }
    return wait(`Waiting for ${namesList(missing)} to start.`, { missingSince: since })
  }
  if (running.length) return wait(`Waiting for ${namesList(running)}.`)
  // Nothing required and nothing started: checks may not have been listed yet, so it waits a little.
  if (!names.length && now - request.askedAt < NO_CHECKS_WAIT_MS) return wait('Waiting to see if any checks start.')
  if (CAN_MERGE.has(pr.mergeState)) return { kind: 'merge', checks: names }
  switch (pr.mergeState) {
    case 'BEHIND':
      return wait(
        `Behind ${pr.base}: its rules want it up to date first. Update the branch and it merges once its checks pass.`,
      )
    case 'DIRTY':
      return wait(`It conflicts with ${pr.base}. Fix the conflicts and push, and it merges once its checks pass.`)
    case 'DRAFT':
      return wait('It’s a draft. Waiting until it’s ready for review.')
    case 'BLOCKED':
      if (pr.review === 'REVIEW_REQUIRED') return wait('Waiting for a review.')
      if (pr.review === 'CHANGES_REQUESTED') return wait('A review asked for changes.')
      // Often GitHub catching up with checks that just passed; else another rule holds it.
      return wait(
        'Its checks passed. Waiting for GitHub to let it merge (another rule, or a conversation to resolve, can hold it).',
      )
    default:
      return wait('Waiting for GitHub to say whether it can merge.')
  }
}

export class MergeWatch {
  private running: Promise<void> | null = null
  private readonly told = new Set<GhProblem>()

  constructor(private readonly deps: MergeWatchDeps) {}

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
   */
  async request(chatId: string, folder: string, repo: string, pr: number): Promise<MergeRequest> {
    const waiting = this.deps.load().find((r) => r.repo === repo && r.pr === pr && mergeActive(r))
    if (waiting) return waiting
    const view = await this.deps.gh.view(folder, pr)
    if (!view.ok) throw new Error(`Couldn’t ask GitHub about #${pr}: ${view.message}`)
    if (view.value.state !== 'OPEN') throw new Error(`#${pr} is ${view.value.state.toLowerCase()} already.`)
    const methods = this.deps.method(repo) ? null : await this.deps.gh.methods(folder, repo, view.value.base)
    const askMethod = methods?.ok && methods.value.allowed.length > 1 ? methods.value : undefined
    if (methods?.ok && methods.value.allowed.length === 1) this.deps.setMethod(repo, methods.value.allowed[0]!)
    const request: MergeRequest = {
      id: randomUUID(),
      chatId,
      folder,
      repo,
      pr,
      title: view.value.title,
      url: view.value.url,
      base: view.value.base,
      head: view.value.head,
      askedAt: this.now(),
      status: 'waiting',
      said: 'Asking GitHub about its checks.',
      checks: [],
      ...(askMethod && { askMethod }),
    }
    this.put([...this.deps.load(), request])
    void this.run()
    return request
  }

  /** Cancel on the card or chip: it stops waiting, and says so. */
  cancel(id: string): void {
    this.end(id, 'cancelled', 'Cancelled. It won’t merge unless you ask again.')
  }

  /** The method picked on the card, kept for the repo so it isn't asked again. */
  setMethod(id: string, method: MergeMethod): void {
    const request = this.deps.load().find((r) => r.id === id)
    if (!request) return
    this.deps.setMethod(request.repo, method)
    this.put(this.deps.load().map((r) => (r.repo === request.repo && r.askMethod ? withoutAsk(r) : r)))
    void this.run()
  }

  /** The window showed, the Mac woke, or the minute's tick: asks about every waiting request. */
  run(): Promise<void> {
    this.running ??= this.pass().finally(() => (this.running = null))
    return this.running
  }

  /** Every minute from main: asks only while a request waits. */
  async tick(): Promise<void> {
    if (this.active()) await this.run()
  }

  private async pass(): Promise<void> {
    const now = this.now()
    // Ended ones are kept a while for the transcript's line.
    const kept = this.deps.load().filter((r) => mergeActive(r) || now - (r.finishedAt ?? now) < ENDED_KEPT_MS)
    if (kept.length !== this.deps.load().length) this.put(kept)
    for (const request of kept.filter(mergeActive)) {
      try {
        await this.step(request)
      } catch (error) {
        // One request's failure is its own: the rest are still asked.
        this.update(request.id, { said: `Couldn’t ask GitHub: ${(error as Error).message}` })
      }
    }
  }

  private async step(request: MergeRequest): Promise<void> {
    const gh = this.deps.gh
    const view = await gh.view(request.folder, request.pr)
    if (!view.ok) return this.cantAsk(request, view)
    if (request.status === 'queued') {
      if (view.value.state === 'MERGED') this.end(request.id, 'merged', `Merged #${request.pr} into ${request.base}.`)
      else if (view.value.state === 'CLOSED') this.end(request.id, 'cancelled', `#${request.pr} was closed on GitHub.`)
      return
    }
    const [checks, required, localHead] = await Promise.all([
      gh.checks(request.folder, request.pr),
      gh.required(request.folder, request.repo, view.value.base),
      gh.localHead(request.folder),
    ])
    if (!checks.ok) return this.cantAsk(request, checks)
    // Rules it can't read: every check that started counts, the safe way.
    const names = required.ok ? required.value : []
    const verdict = judge(request, view.value, checks.value, names, localHead, this.now())
    if (verdict.kind === 'end') return this.end(request.id, verdict.status, verdict.said)
    if (verdict.kind === 'wait') {
      // A check that's started again isn't missing any more.
      return this.update(request.id, {
        said: verdict.said,
        checks: verdict.checks,
        missingSince: verdict.missingSince,
        ...(verdict.head && { head: verdict.head }),
      })
    }
    const method = this.deps.method(request.repo)
    if (!method) {
      const methods = await gh.methods(request.folder, request.repo, request.base)
      if (methods.ok && methods.value.allowed.length === 1) this.deps.setMethod(request.repo, methods.value.allowed[0]!)
      else
        return this.update(request.id, {
          checks: verdict.checks,
          said: 'Its checks passed. Pick how to merge it.',
          ...(methods.ok && { askMethod: methods.value }),
        })
    }
    this.update(request.id, { status: 'merging', checks: verdict.checks, said: 'Its checks passed. Merging.' })
    const merged = await gh.merge(
      request.folder,
      request.repo,
      request.pr,
      request.head,
      this.deps.method(request.repo)!,
    )
    if (!merged.ok) {
      // Next minute it looks again: a push since shows as a new head, a rule as a new reason.
      return this.update(request.id, { status: 'waiting', said: `GitHub didn’t merge it: ${merged.message}` })
    }
    if (merged.value === 'queued')
      return this.update(request.id, {
        status: 'queued',
        said: 'In the merge queue, which merges it when its turn comes.',
      })
    this.end(request.id, 'merged', `Merged #${request.pr} into ${request.base}.`)
  }

  private cantAsk(request: MergeRequest, answer: Extract<GhAnswer<unknown>, { ok: false }>): void {
    if (answer.problem === 'signed-out' || answer.problem === 'no-gh') {
      if (!this.told.has(answer.problem)) this.deps.problem(answer.problem, answer.message)
      this.told.add(answer.problem)
    }
    // Offline, slow: it keeps waiting, and says why.
    this.update(request.id, { said: `Couldn’t ask GitHub (${answer.message}). It tries again in a minute.` })
  }

  private end(id: string, status: 'merged' | 'cancelled' | 'gave-up', said: string): void {
    const request = this.deps.load().find((r) => r.id === id)
    if (!request || !mergeActive(request)) return
    const ended: MergeRequest = { ...withoutAsk(request), status, said, finishedAt: this.now() }
    this.put(this.deps.load().map((r) => (r.id === id ? ended : r)))
    this.deps.ended(ended)
  }

  private update(id: string, change: Partial<MergeRequest>): void {
    const list = this.deps.load()
    const at = list.find((r) => r.id === id)
    // Cancelled while GitHub was asked: the answer is too late to matter.
    if (!at || !mergeActive(at)) return
    const next = { ...at, ...change }
    for (const key of Object.keys(next) as (keyof MergeRequest)[]) if (next[key] === undefined) delete next[key]
    if (JSON.stringify(next) === JSON.stringify(at)) return
    this.put(list.map((r) => (r.id === id ? next : r)))
  }

  private put(list: MergeRequest[]): void {
    this.deps.save(list)
    this.deps.changed(list)
  }
}

const withoutAsk = (request: MergeRequest): MergeRequest => {
  const rest = { ...request }
  delete rest.askMethod
  return rest
}
