import { randomUUID } from 'node:crypto'
import type { PullRequestCheck } from '@shared/github'
import { mergeActive, mergedPrs, namesList, type MergeLayer, type MergeMethod, type MergeRequest } from '@shared/merges'
import type { GhAnswer, GhProblem } from '@shared/settled'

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
  /** The commit checked out in `folder`, to tell the chat's own push from someone else's. */
  localHead(folder: string): Promise<string | null>
}

/** What's below a pull request (`MergeGitHub.below`). */
export interface StackBelow {
  stack: number | null
  base: string
  below: (MergeLayer & { url: string })[]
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
  now?(): number
  /** Waits between asks about a stack's merge; tests don't. */
  wait?(ms: number): Promise<void>
}

/** What to do with a waiting request, from what GitHub says now (`judge`). */
export type Verdict =
  | {
      kind: 'wait'
      said: string
      checks: string[]
      head?: string
      missingSince?: number
      /**
       * Still on its way to merging by itself (checks running, GitHub catching up), so ones asked
       * after it wait their turn. One waiting on a person (a fix, a review) doesn't hold them up.
       */
      holds: boolean
    }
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
    return { kind: 'end', status: 'merged', said: `${mergedPrs(request)} merged into ${request.base} on GitHub.` }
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
    return {
      kind: 'wait',
      said: 'A new commit from this chat: waiting for its checks.',
      checks: names,
      head: pr.head,
      holds: true,
    }
  }
  const wait = (said: string, extra: Partial<Extract<Verdict, { kind: 'wait' }>> = {}): Verdict => ({
    kind: 'wait',
    said,
    checks: names,
    holds: true,
    ...extra,
  })
  // Waiting on a person: the ones behind it in the line go first.
  const stuck = (said: string): Verdict => wait(said, { holds: false })
  if (pr.draft) return stuck('It’s a draft. Waiting until it’s ready for review.')
  const byName = new Map<string, PullRequestCheck[]>()
  for (const check of checks) byName.set(check.name, [...(byName.get(check.name) ?? []), check])
  const missing = names.filter((name) => !byName.has(name))
  const failed = names.filter((name) =>
    byName.get(name)?.some((c) => c.bucket === 'fail' || (required.length > 0 && c.bucket === 'cancel')),
  )
  const running = names.filter((name) => byName.get(name)?.some((c) => c.bucket === 'pending'))
  if (failed.length)
    return stuck(`${namesList(failed)} failed. It merges once ${failed.length === 1 ? 'it passes' : 'they pass'}.`)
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
      return stuck(
        `Behind ${pr.base}: its rules want it up to date first. Update the branch and it merges once its checks pass.`,
      )
    case 'DIRTY':
      return stuck(`It conflicts with ${pr.base}. Fix the conflicts and push, and it merges once its checks pass.`)
    case 'DRAFT':
      return stuck('It’s a draft. Waiting until it’s ready for review.')
    case 'BLOCKED':
      if (pr.review === 'REVIEW_REQUIRED') return stuck('Waiting for a review.')
      if (pr.review === 'CHANGES_REQUESTED') return stuck('A review asked for changes.')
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
   *
   * In a GitHub stack, it merges with the open ones below it, in one go. In a plain chain, the ones
   * below it are asked for too, and each merges after the one below.
   */
  async request(chatId: string, folder: string, repo: string, pr: number): Promise<MergeRequest> {
    const waiting = this.deps.load().find((r) => r.repo === repo && r.pr === pr && mergeActive(r))
    if (waiting) return waiting
    const view = await this.deps.gh.view(folder, pr)
    if (!view.ok) throw new Error(`Couldn’t ask GitHub about #${pr}: ${view.message}`)
    if (view.value.state !== 'OPEN') throw new Error(`#${pr} is ${view.value.state.toLowerCase()} already.`)
    // Merging into another pull request's branch is never what's meant, so not knowing is a no.
    const below = await this.deps.gh.below(folder, repo, pr)
    if (!below.ok) throw new Error(`Couldn’t ask GitHub what’s below #${pr}: ${below.message}`)
    const { base, stack } = below.value
    const methods = this.deps.method(repo) ? null : await this.deps.gh.methods(folder, repo, base)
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
      checks: [],
      ...(askMethod && { askMethod }),
    })
    const asked = make({ ...view.value, pr })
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
          added.push({ ...make(layer), ...(after && { after }) })
        after = layer.pr
      }
      if (after) asked.after = after
    }
    this.put([...list, ...added, asked])
    void this.run()
    return asked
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
          this.update(request.id, { said: `Couldn’t ask GitHub: ${(error as Error).message}` })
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
    const view = await gh.view(request.folder, request.pr)
    if (!view.ok) return this.cantAsk(request, view)
    if (request.status === 'queued') {
      if (view.value.state === 'MERGED') this.end(request.id, 'merged', `Merged #${request.pr} into ${request.base}.`)
      else if (view.value.state === 'CLOSED') this.end(request.id, 'cancelled', `#${request.pr} was closed on GitHub.`)
      return 'free'
    }
    if (request.job) return this.stackMerging(request, request.job, view.value)
    if (request.after) {
      const chain = await this.afterBelow(request, request.after, view.value)
      if (chain) return chain
    }
    const [checks, required, localHead] = await Promise.all([
      gh.checks(request.folder, request.pr),
      gh.required(request.folder, request.repo, request.base),
      gh.localHead(request.folder),
    ])
    if (!checks.ok) return this.cantAsk(request, checks)
    // Rules it can't read: every check that started counts, the safe way.
    const names = required.ok ? required.value : []
    let verdict = judge(request, view.value, checks.value, names, localHead, this.now())
    if (verdict.kind !== 'end' && request.stack) verdict = (await this.layersFirst(request, names)) ?? verdict
    if (verdict.kind === 'end') {
      this.end(request.id, verdict.status, verdict.said)
      return 'free'
    }
    if (verdict.kind === 'wait') {
      // A check that's started again isn't missing any more.
      this.update(request.id, {
        said: verdict.said,
        checks: verdict.checks,
        missingSince: verdict.missingSince,
        place: verdict.holds ? place : undefined,
        ...(verdict.head && { head: verdict.head }),
      })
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
          place: undefined,
          ...(methods.ok && { askMethod: methods.value }),
        })
        return 'holds'
      }
    }
    const how = this.deps.method(request.repo)!
    this.update(request.id, {
      status: 'merging',
      checks: verdict.checks,
      said: `${passed(request)} Merging.`,
      place: undefined,
    })
    if (request.stack) return this.mergeStack(request, how)
    const merged = await gh.merge(request.folder, request.repo, request.pr, request.head, how)
    if (!merged.ok) {
      // Next minute it looks again: a push since shows as a new head, a rule as a new reason.
      this.update(request.id, { status: 'waiting', said: `GitHub didn’t merge it: ${merged.message}` })
      return 'holds'
    }
    if (merged.value === 'queued') {
      this.update(request.id, { status: 'queued', said: 'In the merge queue, which merges it when its turn comes.' })
      return 'moved'
    }
    this.end(request.id, 'merged', `Merged #${request.pr} into ${request.base}.`)
    return 'moved'
  }

  /**
   * A GitHub stack's layers below the one asked: each has to be as ready as the one asked, judged
   * the same way, before GitHub merges them together. Null when they all are. One merged on its
   * own since drops out; one closed, or pushed to by someone else, ends the request.
   */
  private async layersFirst(request: MergeRequest, required: string[]): Promise<Verdict | null> {
    const gh = this.deps.gh
    const below = request.stack!.below
    const answers = await Promise.all(
      below.map((layer) => Promise.all([gh.view(request.folder, layer.pr), gh.checks(request.folder, layer.pr)])),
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
      const verdict = judge(layerRequest, view.value, checks.value, required, null, this.now())
      if (verdict.kind !== 'merge') first = { ...verdict, said: `#${layer.pr}, below it: ${verdict.said}` }
    }
    if (left.length !== below.length) this.update(request.id, { stack: { ...request.stack!, below: left } })
    return first
  }

  /** Starts GitHub's merge of a stack, then asks how it's going for a little while. */
  private async mergeStack(request: MergeRequest, method: MergeMethod): Promise<Turn> {
    const gh = this.deps.gh
    const started = await gh.mergeStack(request.folder, request.repo, request.pr, request.head, method)
    if (!started.ok) {
      this.update(request.id, { status: 'waiting', said: `GitHub didn’t merge them: ${started.message}` })
      return 'holds'
    }
    let turn = this.stackSaid(request, started.value)
    // Usually done in seconds: asked a few times now, else again on the next pass.
    const wait = this.deps.wait ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)))
    for (let ask = 0; ask < 10 && started.value.state === 'running'; ask++) {
      const job = this.deps.load().find((r) => r.id === request.id)?.job
      if (!job) break
      await wait(3000)
      const view = await gh.view(request.folder, request.pr)
      if (!view.ok) break
      turn = await this.stackMerging(request, job, view.value)
      if (turn !== 'holds') break
    }
    // Merging, merged or failed just now: the branch may have moved, so the line waits a pass.
    return turn === 'free' ? 'free' : 'moved'
  }

  /** A stack GitHub is merging: done when its job says so, or the pull request shows merged. */
  private async stackMerging(request: MergeRequest, job: string, view: PullRequestState): Promise<Turn> {
    if (view.state === 'MERGED') return this.stackSaid(request, { state: 'done' })
    const answer = await this.deps.gh.stackJob(request.folder, request.repo, request.pr, job)
    if (!answer.ok) return this.cantAsk(request, answer)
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
        // Judged again from the next pass, which says what's in the way if it still is.
        this.update(request.id, {
          status: 'waiting',
          job: undefined,
          said: `GitHub didn’t merge them: ${answer.message}`,
        })
        return 'holds'
      case 'running':
        this.update(request.id, { job: answer.job, said: 'GitHub is merging them.' })
        return 'holds'
    }
  }

  /**
   * A plain chain's next one up: it waits for the one below to merge, for GitHub to move it onto
   * the branch below that, and, after a squash or rebase, for a restack pockagent can't do yet
   * (15.10). Null once it's on its own, judged like any other.
   */
  private async afterBelow(request: MergeRequest, after: number, view: PullRequestState): Promise<Turn | null> {
    const gh = this.deps.gh
    const below = await gh.view(request.folder, after)
    if (!below.ok) return this.cantAsk(request, below)
    const wait = (said: string): Turn => {
      this.update(request.id, { said, place: undefined })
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
    if (!contains.value)
      return wait(
        `#${after} was squashed or rebased into ${request.base}, so this branch still has its old commits. It needs restacking onto ${request.base} before it can merge, which pockagent can’t do yet.`,
      )
    this.update(request.id, { after: undefined })
    return null
  }

  private cantAsk(request: MergeRequest, answer: Extract<GhAnswer<unknown>, { ok: false }>): Turn {
    if (answer.problem === 'signed-out' || answer.problem === 'no-gh') {
      if (!this.told.has(answer.problem)) this.deps.problem(answer.problem, answer.message)
      this.told.add(answer.problem)
    }
    // Offline, slow: it keeps waiting, and says why.
    this.update(request.id, { said: `Couldn’t ask GitHub (${answer.message}). It tries again in a minute.` })
    return 'free'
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

/**
 * What a request means for the ones after it in its line: `holds` on its way to merging, so they
 * wait their turn; `free` waiting on a person or ended; `moved` merged, or merging, just now.
 */
type Turn = 'holds' | 'free' | 'moved'

const passed = (request: MergeRequest): string => (request.stack ? 'Their checks passed.' : 'Its checks passed.')

const withoutAsk = (request: MergeRequest): MergeRequest => {
  const rest = { ...request }
  delete rest.askMethod
  return rest
}
