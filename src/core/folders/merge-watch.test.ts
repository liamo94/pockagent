import { describe, expect, it, vi } from 'vitest'
import type { UpdateDone, UpdateResult } from '@shared/git'
import type { CheckBucket, PullRequestCheck } from '@shared/github'
import type { MergeMethod, MergeRequest } from '@shared/merges'
import type { GhAnswer } from '@shared/settled'
import type { RestackFrom } from './restack'
import {
  judge,
  BelowError,
  MergeWatch,
  HELD_MS,
  JOB_LOST_MS,
  JOB_404_AFTER_MS,
  PUSH_LAG_MS,
  MAX_UPDATES,
  UPDATE_SHOWN_MS,
  MISSING_CHECK_MS,
  MISSING_HOLD_MS,
  NO_CHECKS_WAIT_MS,
  type MergeDone,
  type MergeGitHub,
  type PullRequestState,
  type StackBelow,
  type StackJob,
} from './merge-watch'

const check = (name: string, bucket: CheckBucket, required = false): PullRequestCheck => ({
  name,
  workflow: 'CI',
  bucket,
  required,
  link: `https://github.com/me/app/runs/${name}`,
})

const view = (change: Partial<PullRequestState> = {}): PullRequestState => ({
  state: 'OPEN',
  draft: false,
  mergeState: 'CLEAN',
  review: '',
  head: 'aaa',
  branch: 'fix-login',
  base: 'main',
  title: 'Fix the login',
  url: 'https://github.com/me/app/pull/7',
  ...change,
})

const request = (change: Partial<MergeRequest> = {}): MergeRequest => ({
  id: 'r1',
  chatId: 'c1',
  folder: '/repo',
  repo: 'me/app',
  pr: 7,
  title: 'Fix the login',
  url: 'https://github.com/me/app/pull/7',
  base: 'main',
  head: 'aaa',
  askedAt: 0,
  status: 'waiting',
  said: '',
  checks: [],
  ...change,
})

const REQUIRED = ['Checks (Linux)', 'Changelog']

describe('judge', () => {
  it('merges when the required checks pass, whatever the others did', () => {
    const checks = [check('Checks (Linux)', 'pass'), check('Changelog', 'pass'), check('Tests (macOS)', 'cancel')]
    expect(judge(request(), view({ mergeState: 'UNSTABLE' }), checks, REQUIRED, 'not', 0)).toEqual({
      kind: 'merge',
      checks: REQUIRED,
    })
  })

  it('waits while a required check runs or has failed, naming it', () => {
    const running = [check('Checks (Linux)', 'pending'), check('Changelog', 'pass')]
    expect(judge(request(), view({ mergeState: 'BLOCKED' }), running, REQUIRED, 'not', 0)).toMatchObject({
      kind: 'wait',
      said: 'Waiting for Checks (Linux).',
    })
    const failed = [check('Checks (Linux)', 'fail'), check('Changelog', 'cancel')]
    expect(judge(request(), view(), failed, REQUIRED, 'not', 0)).toMatchObject({
      kind: 'wait',
      said: 'Checks (Linux) and Changelog failed. It merges once they pass.',
      failed: REQUIRED,
      holds: false,
    })
  })

  it('gives up on a required check that never starts, after an hour', () => {
    const checks = [check('Checks (Linux)', 'pass')]
    const first = judge(request(), view(), checks, REQUIRED, 'not', 1000)
    expect(first).toMatchObject({ kind: 'wait', said: 'Waiting for Changelog to start.', missingSince: 1000 })
    const later = judge(request({ missingSince: 1000 }), view(), checks, REQUIRED, 'not', 1000 + MISSING_CHECK_MS)
    expect(later).toMatchObject({ kind: 'end', status: 'gave-up' })
  })

  it('with nothing required, waits for every check that started, and a little for some to start', () => {
    expect(judge(request(), view(), [check('a', 'pass'), check('b', 'pending')], [], 'not', 0)).toMatchObject({
      kind: 'wait',
      checks: ['a', 'b'],
    })
    expect(judge(request(), view(), [check('a', 'pass'), check('b', 'skipping')], [], 'not', 0)).toEqual({
      kind: 'merge',
      checks: ['a'],
    })
    expect(judge(request(), view(), [], [], 'not', 0)).toMatchObject({ kind: 'wait' })
    expect(judge(request(), view(), [], [], 'not', NO_CHECKS_WAIT_MS)).toMatchObject({ kind: 'merge' })
  })

  it('cancels on someone else’s push, and moves on to a commit from the chat’s own folder', () => {
    const checks = [check('Checks (Linux)', 'pass'), check('Changelog', 'pass')]
    expect(judge(request(), view({ head: 'bbb' }), checks, REQUIRED, 'not', 0)).toMatchObject({
      kind: 'end',
      status: 'cancelled',
    })
    expect(judge(request(), view({ head: 'bbb' }), checks, REQUIRED, 'pushed', 0)).toMatchObject({
      kind: 'wait',
      head: 'bbb',
      said: 'A new commit from this chat: waiting for its checks.',
    })
  })

  it('says what else it waits for: a draft, a review, an update, conflicts', () => {
    const green = [check('Checks (Linux)', 'pass'), check('Changelog', 'pass')]
    const said = (pr: Partial<PullRequestState>) => {
      const verdict = judge(request(), view(pr), green, REQUIRED, 'not', 0)
      return verdict.kind === 'wait' ? verdict.said : verdict.kind
    }
    expect(said({ draft: true })).toMatch(/draft/)
    expect(said({ mergeState: 'BLOCKED', review: 'REVIEW_REQUIRED' })).toBe('Waiting for a review.')
    expect(said({ mergeState: 'BEHIND' })).toMatch(/^Behind main/)
    expect(said({ mergeState: 'DIRTY' })).toMatch(/conflicts with main/)
    expect(said({ mergeState: 'UNKNOWN' })).toMatch(/Waiting for GitHub/)
  })

  it('marks what waits on you, not on GitHub or CI, so the chat shows Needs you', () => {
    const you = (
      pr: Partial<PullRequestState>,
      checks = [check('Checks (Linux)', 'pass'), check('Changelog', 'pass')],
    ) => {
      const verdict = judge(request(), view(pr), checks, REQUIRED, 'not', 0)
      return verdict.kind === 'wait' ? !!verdict.you : verdict.kind
    }
    expect(you({ draft: true })).toBe(true)
    expect(you({ mergeState: 'BLOCKED', review: 'REVIEW_REQUIRED' })).toBe(true)
    expect(you({ mergeState: 'BEHIND' })).toBe(true)
    expect(you({ mergeState: 'DIRTY' })).toBe(true)
    expect(you({}, [check('Checks (Linux)', 'fail'), check('Changelog', 'pass')])).toBe(true)
    expect(you({}, [check('Checks (Linux)', 'pending'), check('Changelog', 'pass')])).toBe(false)
    expect(you({ mergeState: 'UNKNOWN' })).toBe(false)
  })

  it('ends when GitHub says merged or closed', () => {
    expect(judge(request(), view({ state: 'MERGED' }), [], REQUIRED, 'not', 0)).toMatchObject({ status: 'merged' })
    expect(judge(request(), view({ state: 'CLOSED' }), [], REQUIRED, 'not', 0)).toMatchObject({ status: 'cancelled' })
  })
})

const GREEN = [check('Checks (Linux)', 'pass'), check('Changelog', 'pass')]

/** A fake GitHub, whose answers a test changes between passes: #7 is `view`, the rest `others`. */
function fakeGitHub() {
  const state = {
    view: view(),
    checks: [check('Checks (Linux)', 'pending'), check('Changelog', 'pass')] as PullRequestCheck[],
    required: REQUIRED,
    allowed: ['merge', 'squash'] as MergeMethod[],
    local: null as string | null,
    lagging: null as string | null,
    merge: { ok: true, value: 'merged' } as GhAnswer<MergeDone>,
    others: {} as Record<number, { view: PullRequestState; checks: PullRequestCheck[] }>,
    below: { stack: null, base: 'main', below: [] } as StackBelow,
    job: { state: 'done' } as StackJob,
    contains: true,
    /** What the top of a chain is restacked past, once the one below merged by squash (15.10a). */
    restack: { past: 'h3' } as RestackFrom,
    inQueue: true,
  }
  const ok = <T>(value: T): GhAnswer<T> => ({ ok: true, value })
  const viewOf = (pr: number) => (pr === 7 ? state.view : state.others[pr]!.view)
  const setView = (pr: number, change: Partial<PullRequestState>) => {
    if (pr === 7) state.view = { ...state.view, ...change }
    else state.others[pr]!.view = { ...state.others[pr]!.view, ...change }
  }
  const merged = vi.fn<MergeGitHub['merge']>(async (_folder, _repo, pr) => {
    // Queued, GitHub merges it later, when a test says so.
    if (state.merge.ok && state.merge.value === 'merged') setView(pr, { state: 'MERGED' })
    return state.merge
  })
  const stacked = vi.fn<MergeGitHub['mergeStack']>(async () => ok(state.job))
  const gh: MergeGitHub = {
    view: async (_folder, _repo, pr) => ok(viewOf(pr)),
    checks: async (_folder, _repo, pr) => ok(pr === 7 ? state.checks : state.others[pr]!.checks),
    required: async () => ok(state.required),
    methods: async () => ok({ allowed: state.allowed, preferred: 'merge' as MergeMethod }),
    merge: merged,
    pushedFrom: async (_folder, _branch, sha) =>
      state.local === sha ? 'pushed' : state.lagging === sha ? 'ahead' : 'not',
    below: async () => ok(state.below),
    mergeStack: stacked,
    stackJob: async () => ok(state.job),
    inQueue: async () => ok(state.inQueue),
    contains: async () => ok(state.contains),
    restackFrom: vi.fn<MergeGitHub['restackFrom']>(async () => ok(state.restack)),
  }
  /** Another open pull request, green unless told otherwise. */
  const other = (pr: number, change: Partial<PullRequestState> = {}, checks = GREEN) => {
    state.others[pr] = {
      view: view({ head: `h${pr}`, url: `https://github.com/me/app/pull/${pr}`, ...change }),
      checks,
    }
  }
  return { gh, state, merged, stacked, other, setView }
}

function watchWith(
  gh: MergeGitHub,
  now = () => 0,
  initial: MergeRequest[] = [],
  updater?: ConstructorParameters<typeof MergeWatch>[0]['updater'],
) {
  let saved: MergeRequest[] = initial
  const folder = { there: true }
  const methods: Record<string, MergeMethod> = {}
  const ended = vi.fn()
  const watch = new MergeWatch({
    gh,
    load: () => saved,
    save: (list) => (saved = list),
    method: (repo) => methods[repo] ?? null,
    setMethod: (repo, method) => (methods[repo] = method),
    changed: () => {},
    ended,
    problem: vi.fn(),
    now,
    wait: async () => {},
    exists: () => folder.there,
    ...(updater && { updater }),
  })
  return { watch, ended, methods, folder, list: () => saved }
}

describe('MergeWatch', () => {
  it('asks the method once, waits for the checks, then merges the commit that went green', async () => {
    const { gh, state, merged } = fakeGitHub()
    const { watch, ended, methods, list } = watchWith(gh)
    const asked = await watch.request('c1', '/repo', 'me/app', 7)
    expect(asked.askMethod).toEqual({ allowed: ['merge', 'squash'], preferred: 'merge' })
    await watch.run()
    expect(list()[0]).toMatchObject({ status: 'waiting', said: 'Waiting for Checks (Linux).', checks: REQUIRED })
    expect(list()[0]?.you).toBeUndefined()
    // A failed check waits on you, until it passes.
    state.checks = [check('Checks (Linux)', 'fail'), check('Changelog', 'pass')]
    await watch.run()
    expect(list()[0]).toMatchObject({ failed: ['Checks (Linux)'], you: true })
    state.checks = [check('Checks (Linux)', 'pending'), check('Changelog', 'pass')]
    await watch.run()
    expect(list()[0]?.you).toBeUndefined()
    state.checks = [check('Checks (Linux)', 'pass'), check('Changelog', 'pass')]
    await watch.run()
    // Green, but no method yet: it doesn't pick one for you.
    expect(merged).not.toHaveBeenCalled()
    expect(list()[0]).toMatchObject({ said: 'Its checks passed. Pick how to merge it.', you: true })
    watch.setMethod(asked.id, 'squash')
    expect(methods['me/app']).toBe('squash')
    await watch.run()
    expect(merged).toHaveBeenCalledWith('/repo', 'me/app', 7, 'aaa', 'squash')
    expect(list()[0]).toMatchObject({ status: 'merged', said: 'Merged #7 into main.' })
    expect(list()[0]?.askMethod).toBeUndefined()
    expect(ended).toHaveBeenCalledTimes(1)
    // Asked again, it's a new request: the ended one doesn't count.
    expect(watch.active()).toBe(false)
  })

  it('uses the only method allowed without asking, and returns the waiting request when asked twice', async () => {
    const { gh, state } = fakeGitHub()
    state.allowed = ['rebase']
    const { watch, methods } = watchWith(gh)
    const first = await watch.request('c1', '/repo', 'me/app', 7)
    expect(first.askMethod).toBeUndefined()
    expect(methods['me/app']).toBe('rebase')
    expect((await watch.request('c2', '/repo', 'me/app', 7)).id).toBe(first.id)
  })

  it('cancels, and an answer that comes after doesn’t bring it back', async () => {
    const { gh } = fakeGitHub()
    const { watch, list, ended } = watchWith(gh)
    const asked = await watch.request('c1', '/repo', 'me/app', 7)
    watch.cancel(asked.id)
    await watch.run()
    expect(list()[0]).toMatchObject({ status: 'cancelled' })
    expect(ended).toHaveBeenCalledTimes(1)
  })

  it('keeps waiting, and says why, when GitHub refuses the merge', async () => {
    const { gh, state } = fakeGitHub()
    state.allowed = ['merge']
    state.checks = [check('Checks (Linux)', 'pass'), check('Changelog', 'pass')]
    state.merge = { ok: false, problem: 'failed', message: 'gh: Pull Request is not mergeable (HTTP 405)' }
    const { watch, list } = watchWith(gh)
    await watch.request('c1', '/repo', 'me/app', 7)
    await watch.run()
    expect(list()[0]).toMatchObject({
      status: 'waiting',
      said: 'GitHub didn’t merge it: gh: Pull Request is not mergeable (HTTP 405)',
      you: true,
    })
  })

  it('counts a merge queue as queued until GitHub says merged', async () => {
    const { gh, state } = fakeGitHub()
    state.allowed = ['merge']
    state.checks = [check('Checks (Linux)', 'pass'), check('Changelog', 'pass')]
    state.merge = { ok: true, value: 'queued' }
    const { watch, list } = watchWith(gh)
    await watch.request('c1', '/repo', 'me/app', 7)
    await watch.run()
    expect(list()[0]).toMatchObject({ status: 'queued' })
    state.view = { ...state.view, state: 'MERGED' }
    await watch.run()
    expect(list()[0]).toMatchObject({ status: 'merged' })
  })

  it('forgets ended requests after a month, and refuses a pull request that isn’t open', async () => {
    const { gh, state } = fakeGitHub()
    let now = 0
    const { watch, list } = watchWith(gh, () => now)
    const asked = await watch.request('c1', '/repo', 'me/app', 7)
    watch.cancel(asked.id)
    // The pass asking started is over first.
    await watch.run()
    now = 31 * 24 * 60 * 60_000
    await watch.run()
    expect(list()).toEqual([])
    state.view = { ...state.view, state: 'MERGED' }
    await expect(watch.request('c1', '/repo', 'me/app', 7)).rejects.toThrow('#7 is merged already.')
  })

  it('merges one at a time into a branch, in the order asked, and says where each is in the line', async () => {
    const { gh, state, merged, other } = fakeGitHub()
    state.allowed = ['merge']
    other(8)
    other(9, {}, [check('Checks (Linux)', 'fail'), check('Changelog', 'pass')])
    const { watch, list } = watchWith(gh)
    await watch.request('c1', '/repo', 'me/app', 7)
    await watch.request('c2', '/repo', 'me/app', 9)
    await watch.request('c3', '/repo', 'me/app', 8)
    await watch.run()
    // #7's checks still run, so #8 waits its turn; #9 failed, so it doesn't hold #8 up.
    const [seven, nine, eight] = list()
    expect(seven).toMatchObject({ status: 'waiting', said: 'Waiting for Checks (Linux).' })
    expect(seven?.place).toBeUndefined()
    expect(nine?.place).toBeUndefined()
    expect(eight).toMatchObject({ said: 'Its checks passed. Waiting its turn.', place: { position: 2, after: 7 } })
    expect(merged).not.toHaveBeenCalled()
    state.checks = GREEN
    await watch.run()
    // One merge a pass: #8 is judged against the moved branch next time.
    expect(merged.mock.calls.map((call) => call[2])).toEqual([7])
    await watch.run()
    expect(merged.mock.calls.map((call) => call[2])).toEqual([7, 8])
    expect(list().find((r) => r.pr === 8)).toMatchObject({ status: 'merged' })
    expect(list().find((r) => r.pr === 9)).toMatchObject({ status: 'waiting' })
  })

  it('merges a GitHub stack in one go, once the layers below are green too', async () => {
    const { gh, state, merged, stacked, other } = fakeGitHub()
    state.allowed = ['merge']
    state.checks = GREEN
    state.view = view({ base: 'chain-a' })
    other(3, {}, [check('Checks (Linux)', 'pending'), check('Changelog', 'pass')])
    state.below = { stack: 9, base: 'main', below: [{ pr: 3, head: 'h3', title: 'Bottom', url: '' }] }
    state.job = { state: 'running', job: 'job-1' }
    const { watch, list } = watchWith(gh)
    const asked = await watch.request('c1', '/repo', 'me/app', 7, { agreed: [3] })
    expect(asked).toMatchObject({ base: 'main', stack: { number: 9, below: [{ pr: 3, head: 'h3' }] } })
    await watch.run()
    expect(list()[0]).toMatchObject({ status: 'waiting', said: '#3, below it: Waiting for Checks (Linux).' })
    state.others[3]!.checks = GREEN
    await watch.run()
    expect(merged).not.toHaveBeenCalled()
    expect(stacked).toHaveBeenCalledWith('/repo', 'me/app', 7, 'aaa', 'merge')
    // Still going after a few asks: the next pass asks again, and doesn't merge twice.
    expect(list()[0]).toMatchObject({ status: 'merging', job: 'job-1', said: 'GitHub is merging them.' })
    state.job = { state: 'done' }
    await watch.run()
    expect(stacked).toHaveBeenCalledTimes(1)
    expect(list()[0]).toMatchObject({ status: 'merged', said: 'Merged #3 and #7 into main.' })
  })

  it('cancels a stack when someone else pushes to a layer below', async () => {
    const { gh, state, other } = fakeGitHub()
    state.checks = GREEN
    other(3, { head: 'new' })
    state.below = { stack: 9, base: 'main', below: [{ pr: 3, head: 'h3', title: 'Bottom', url: '' }] }
    const { watch, list } = watchWith(gh)
    await watch.request('c1', '/repo', 'me/app', 7, { agreed: [3] })
    await watch.run()
    expect(list()[0]).toMatchObject({ status: 'cancelled', said: expect.stringMatching(/^#3, below it: Someone else/) })
  })

  it('merges a plain chain from the bottom, and waits for a restack after a squash', async () => {
    const { gh, state, merged, other, setView } = fakeGitHub()
    state.allowed = ['squash']
    state.checks = GREEN
    state.view = view({ base: 'chain-a' })
    other(3, {}, [check('Checks (Linux)', 'pending'), check('Changelog', 'pass')])
    state.below = { stack: null, base: 'main', below: [{ pr: 3, head: 'h3', title: 'Bottom', url: '' }] }
    const { watch, list } = watchWith(gh)
    await watch.request('c1', '/repo', 'me/app', 7, { agreed: [3] })
    // The one below is asked for too, first, and the top waits on it.
    expect(list().map((r) => [r.pr, r.after, r.base])).toEqual([
      [3, undefined, 'main'],
      [7, 3, 'main'],
    ])
    await watch.run()
    expect(list()[1]?.said).toBe('Waiting for #3, below it, to merge first.')
    state.others[3]!.checks = GREEN
    await watch.run()
    expect(merged.mock.calls.map((call) => call[2])).toEqual([3])
    await watch.run()
    expect(list()[1]?.said).toMatch(/^#3 has merged. Waiting for GitHub to move it onto main/)
    setView(7, { base: 'main' })
    state.contains = false
    await watch.run()
    expect(list()[1]?.said).toMatch(/^#3 was squashed or rebased into main/)
    expect(merged).toHaveBeenCalledTimes(1)
    state.contains = true
    await watch.run()
    expect(merged.mock.calls.map((call) => call[2])).toEqual([3, 7])
    expect(list()[1]).toMatchObject({ status: 'merged' })
    expect(list()[1]?.after).toBeUndefined()
  })

  it('doesn’t merge one cancelled while GitHub was being asked, nor cancel one merging', async () => {
    const { gh, state, merged } = fakeGitHub()
    state.allowed = ['merge']
    state.checks = GREEN
    let cancelNow = (): void => {}
    gh.required = async () => {
      cancelNow()
      return { ok: true, value: REQUIRED }
    }
    const { watch, list } = watchWith(gh)
    // Cancelled while the first pass asks GitHub for the required checks.
    cancelNow = () => void (list()[0] && watch.cancel(list()[0]!.id))
    await watch.request('c1', '/repo', 'me/app', 7)
    await watch.run()
    expect(merged).not.toHaveBeenCalled()
    expect(list()[0]).toMatchObject({ status: 'cancelled' })
    // Once GitHub's asked to merge, Cancel says it can't.
    cancelNow = () => {}
    const again = await watch.request('c1', '/repo', 'me/app', 7)
    merged.mockImplementationOnce(async () => {
      expect(() => watch.cancel(again.id)).toThrow('GitHub is merging #7 now, so it can’t be stopped.')
      return { ok: true, value: 'merged' }
    })
    await watch.run()
    expect(list()[1]).toMatchObject({ status: 'merged' })
  })

  it('makes one request when asked twice at once', async () => {
    const { gh } = fakeGitHub()
    const { watch, list } = watchWith(gh)
    const [a, b] = await Promise.all([
      watch.request('c1', '/repo', 'me/app', 7),
      watch.request('c2', '/repo', 'me/app', 7),
    ])
    expect(a.id).toBe(b.id)
    expect(list()).toHaveLength(1)
  })

  it('lets the line go by one GitHub holds for long, and ends one taken out of the merge queue', async () => {
    const { gh, state, merged, other } = fakeGitHub()
    state.allowed = ['merge']
    state.checks = GREEN
    state.view = view({ mergeState: 'BLOCKED' })
    other(8)
    let now = 0
    const { watch, list } = watchWith(gh, () => now)
    await watch.request('c1', '/repo', 'me/app', 7)
    await watch.request('c1', '/repo', 'me/app', 8)
    await watch.run()
    await watch.run()
    expect(list()[1]?.place).toEqual({ position: 2, after: 7 })
    now = HELD_MS
    await watch.run()
    expect(merged.mock.calls.map((call) => call[2])).toEqual([8])
    // A merge queue that lets it go without merging: it stops rather than queueing it again.
    state.view = view()
    state.merge = { ok: true, value: 'queued' }
    await watch.run()
    expect(list()[0]).toMatchObject({ status: 'queued' })
    // The fake marks a merge merged: still open, out of the queue.
    state.view = view()
    state.inQueue = false
    await watch.run()
    expect(list()[0]).toMatchObject({ status: 'gave-up', said: expect.stringMatching(/^It left the merge queue/) })
  })

  it('waits for checks to appear on the chat’s own push, and counts a cancelled check as failed', async () => {
    const { gh, state, merged } = fakeGitHub()
    state.allowed = ['merge']
    state.required = []
    state.checks = [check('a', 'pending')]
    let now = NO_CHECKS_WAIT_MS * 5
    const { watch, list } = watchWith(gh, () => now)
    await watch.request('c1', '/repo', 'me/app', 7)
    await watch.run()
    state.view = view({ head: 'bbb' })
    state.local = 'bbb'
    state.checks = []
    await watch.run()
    expect(list()[0]).toMatchObject({ head: 'bbb', headAt: now })
    await watch.run()
    expect(list()[0]?.said).toBe('Waiting to see if any checks start.')
    state.checks = [check('a', 'cancel')]
    now += NO_CHECKS_WAIT_MS
    await watch.run()
    expect(list()[0]?.said).toBe('a failed. It merges once it passes.')
    expect(merged).not.toHaveBeenCalled()
  })

  it('cancels a chain together: the ones above, and the ones asked for with it', async () => {
    const { gh, state, other } = fakeGitHub()
    state.view = view({ base: 'b' })
    other(3)
    other(5, { base: 'c' })
    const below = [
      { pr: 3, head: 'h3', title: 'Bottom', url: '' },
      { pr: 5, head: 'h5', title: 'Middle', url: '' },
    ]
    state.below = { stack: null, base: 'main', below }
    const { watch, list } = watchWith(gh)
    const top = await watch.request('c1', '/repo', 'me/app', 7, { agreed: [3, 5] })
    watch.cancel(top.id)
    expect(list().map((r) => r.status)).toEqual(['cancelled', 'cancelled', 'cancelled'])
    const again = await watch.request('c1', '/repo', 'me/app', 7, { agreed: [3, 5] })
    const bottom = list().find((r) => r.pr === 3 && r.status === 'waiting')!
    watch.cancel(bottom.id)
    expect(list().find((r) => r.id === again.id)?.status).toBe('cancelled')
  })

  it('cancels a stack that’s grown below since it was asked', async () => {
    const { gh, state, stacked, other } = fakeGitHub()
    state.allowed = ['merge']
    state.checks = GREEN
    other(3)
    other(4)
    state.below = { stack: 9, base: 'main', below: [{ pr: 3, head: 'h3', title: 'Bottom', url: '' }] }
    const { watch, list } = watchWith(gh)
    await watch.request('c1', '/repo', 'me/app', 7, { agreed: [3] })
    state.below = { ...state.below, below: [...state.below.below, { pr: 4, head: 'h4', title: 'New', url: '' }] }
    await watch.run()
    expect(stacked).not.toHaveBeenCalled()
    expect(list()[0]).toMatchObject({ status: 'cancelled', said: expect.stringMatching(/^The stack changed: #4/) })
  })

  it('refuses a chain that goes into a branch it mustn’t merge into', async () => {
    const { gh, state } = fakeGitHub()
    state.below = {
      stack: null,
      base: 'old',
      below: [],
      refused: '#7 goes into old, the branch of #2, which is merged.',
    }
    const { watch, list } = watchWith(gh)
    await expect(watch.request('c1', '/repo', 'me/app', 7)).rejects.toThrow('#7 goes into old')
    expect(list()).toEqual([])
  })

  it('lets the line go by a check that hasn’t started in five minutes', async () => {
    const { gh, state, merged, other } = fakeGitHub()
    state.allowed = ['merge']
    state.checks = [check('Changelog', 'pass')]
    other(8)
    let now = 0
    const { watch, list } = watchWith(gh, () => now)
    await watch.request('c1', '/repo', 'me/app', 7)
    await watch.request('c1', '/repo', 'me/app', 8)
    await watch.run()
    await watch.run()
    expect(list()[1]?.place).toEqual({ position: 2, after: 7 })
    now = MISSING_HOLD_MS
    await watch.run()
    expect(merged.mock.calls.map((call) => call[2])).toEqual([8])
    expect(list()[0]?.said).toBe('Waiting for Checks (Linux) to start.')
  })

  it('refuses to cancel one in the merge queue, which merges it anyway', async () => {
    const { gh, state } = fakeGitHub()
    state.allowed = ['merge']
    state.checks = GREEN
    state.merge = { ok: true, value: 'queued' }
    const { watch, list } = watchWith(gh)
    const asked = await watch.request('c1', '/repo', 'me/app', 7)
    await watch.run()
    state.view = view()
    expect(list()[0]?.status).toBe('queued')
    expect(() => watch.cancel(asked.id)).toThrow(/in the merge queue/)
  })

  it('picks up one cut off while merging: merged if GitHub did, merged now if not', async () => {
    const cut = (id: string, pr: number): MergeRequest => ({
      id,
      chatId: 'c1',
      folder: '/repo',
      repo: 'me/app',
      pr,
      title: '',
      url: '',
      base: 'main',
      head: pr === 7 ? 'aaa' : `h${pr}`,
      askedAt: 0,
      status: 'merging',
      said: 'Its checks passed. Merging.',
      checks: REQUIRED,
    })
    const { gh, state, merged, other } = fakeGitHub()
    state.allowed = ['merge']
    state.checks = GREEN
    state.view = view({ state: 'MERGED' })
    other(8)
    const { watch, list, methods } = watchWith(gh, () => 0, [cut('a', 7), cut('b', 8)])
    methods['me/app'] = 'merge'
    await watch.run()
    expect(list()[0]).toMatchObject({ status: 'merged' })
    expect(merged.mock.calls.map((call) => call[2])).toEqual([8])
    expect(list()[1]).toMatchObject({ status: 'merged' })
  })

  it('ends a chain above one that gave up, and stops when its folder goes', async () => {
    const { gh, state, other } = fakeGitHub()
    state.view = view({ base: 'b' })
    other(3)
    state.below = { stack: null, base: 'main', below: [{ pr: 3, head: 'h3', title: 'Bottom', url: '' }] }
    const { watch, list, folder } = watchWith(gh)
    await watch.request('c1', '/repo', 'me/app', 7, { agreed: [3] })
    await watch.run()
    // Someone else pushes to the bottom: it's cancelled, and the top with it.
    other(3, { head: 'theirs' })
    await watch.run()
    expect(list().map((r) => [r.pr, r.status])).toEqual([
      [3, 'cancelled'],
      [7, 'cancelled'],
    ])
    expect(list()[1]?.said).toBe('#3, below it, won’t merge, so it won’t either.')
    state.below = { ...state.below, below: [{ pr: 3, head: 'theirs', title: 'Bottom', url: '' }] }
    folder.there = false
    await watch.request('c1', '/repo', 'me/app', 7, { agreed: [3] })
    await watch.run()
    // The bottom stops first, and takes the top with it.
    expect(list().at(-2)).toMatchObject({ pr: 3, status: 'gave-up', said: expect.stringMatching(/^Its folder went/) })
    expect(list().at(-1)).toMatchObject({ pr: 7, status: 'cancelled' })
  })
})

describe('MergeWatch, group B review', () => {
  it('cancels one whose base changed on GitHub, rather than merge it there', async () => {
    const { gh, state, merged } = fakeGitHub()
    state.allowed = ['merge']
    const { watch, list } = watchWith(gh)
    await watch.request('c1', '/repo', 'me/app', 7)
    await watch.run()
    state.view = { ...state.view, base: 'production' }
    state.checks = GREEN
    await watch.run()
    expect(merged).not.toHaveBeenCalled()
    expect(list()[0]).toMatchObject({
      status: 'cancelled',
      said: 'Its base changed to production on GitHub, so it won’t merge into main. Ask again to merge it into production.',
    })
  })

  it('cancels a stack whose bottom moved onto another branch', async () => {
    const { gh, state, stacked } = fakeGitHub()
    state.allowed = ['merge']
    state.checks = GREEN
    state.view = view({ base: 'chain-a' })
    state.below = { stack: 9, base: 'main', below: [] }
    const { watch, list } = watchWith(gh)
    await watch.request('c1', '/repo', 'me/app', 7)
    state.below = { stack: 9, base: 'production', below: [] }
    await watch.run()
    expect(stacked).not.toHaveBeenCalled()
    expect(list()[0]).toMatchObject({ status: 'cancelled', said: expect.stringMatching(/^The stack’s base changed/) })
  })

  it('lets the line go by a stack GitHub refuses to merge', async () => {
    const { gh, state, merged, other } = fakeGitHub()
    state.allowed = ['merge']
    state.checks = GREEN
    state.below = { stack: 9, base: 'main', below: [] }
    other(8)
    gh.mergeStack = async () => ({
      ok: false,
      problem: 'failed',
      message: 'Repository rule violations found (HTTP 409)',
    })
    const { watch, list } = watchWith(gh)
    await watch.request('c1', '/repo', 'me/app', 7)
    state.below = { stack: null, base: 'main', below: [] }
    await watch.request('c2', '/repo', 'me/app', 8)
    await watch.run()
    await watch.run()
    expect(merged.mock.calls.map((call) => call[2])).toEqual([8])
    expect(list()[0]).toMatchObject({
      status: 'waiting',
      said: expect.stringMatching(/^GitHub didn’t merge them/),
      you: true,
    })
  })

  it('lets go of a stack’s merge GitHub can’t say anything about, so it can be cancelled', async () => {
    const { gh } = fakeGitHub()
    let now = 0
    const merging = request({ status: 'merging', job: 'j1', jobAt: 0, stack: { number: 9, below: [] } })
    let answer: GhAnswer<StackJob> = { ok: false, problem: 'failed', message: 'HTTP 502' }
    gh.stackJob = async () => answer
    const { watch, list } = watchWith(gh, () => now, [merging])
    await watch.run()
    // A blip: still merging, and it says why it couldn't ask.
    expect(list()[0]).toMatchObject({ status: 'merging', jobLostSince: 0 })
    now = JOB_LOST_MS
    await watch.run()
    expect(list()[0]).toMatchObject({ status: 'waiting', said: expect.stringMatching(/^GitHub can’t say how/) })
    expect(list()[0]?.job).toBeUndefined()
    // It may still merge, and Cancel says so.
    expect(watch.cancel('r1')).toMatchObject([{ pr: 7, said: expect.stringMatching(/GitHub may still finish/) }])
    // GitHub saying it doesn't know the job lets it go at once, once it's a minute old: just
    // after it started, that may be GitHub catching up.
    answer = { ok: false, problem: 'failed', message: 'gh: Not Found (HTTP 404)' }
    let then = JOB_404_AFTER_MS - 1
    const { watch: other, list: otherList } = watchWith(gh, () => then, [merging])
    await other.run()
    expect(otherList()[0]).toMatchObject({ status: 'merging' })
    then = JOB_404_AFTER_MS
    await other.run()
    expect(otherList()[0]).toMatchObject({ status: 'waiting', jobLost: true })
  })

  it('waits, rather than merge, when the base’s required checks can’t be read', async () => {
    const { gh, state, merged } = fakeGitHub()
    state.allowed = ['merge']
    state.checks = [check('Changelog', 'pass')]
    const { watch, list } = watchWith(gh, () => NO_CHECKS_WAIT_MS * 2)
    await watch.request('c1', '/repo', 'me/app', 7)
    gh.required = async () => ({ ok: false, problem: 'offline', message: 'error connecting to api.github.com' })
    await watch.run()
    expect(merged).not.toHaveBeenCalled()
    expect(list()[0]).toMatchObject({ status: 'waiting', said: expect.stringMatching(/^Couldn’t ask GitHub/) })
  })

  it('names the required checks from the start', async () => {
    const { gh } = fakeGitHub()
    const { watch } = watchWith(gh)
    expect((await watch.request('c1', '/repo', 'me/app', 7)).checks).toEqual(REQUIRED)
  })

  it('refuses one built on others that weren’t all agreed to, naming them; agreed, asks for them too', async () => {
    const { gh, state, other } = fakeGitHub()
    other(3, { title: 'Bottom' })
    state.below = { stack: null, base: 'main', below: [{ pr: 3, head: 'h3', title: 'Bottom', url: '' }] }
    const { watch, list } = watchWith(gh)
    const refused = watch.request('c1', '/repo', 'me/app', 7)
    await expect(refused).rejects.toThrow('#7 is built on #3 (Bottom), so merging it merges that one first.')
    await expect(refused).rejects.toBeInstanceOf(BelowError)
    expect(list()).toEqual([])
    // One joined below since the label or the answer named the others: refused again.
    await expect(watch.request('c1', '/repo', 'me/app', 7, { agreed: [2] })).rejects.toBeInstanceOf(BelowError)
    await watch.request('c1', '/repo', 'me/app', 7, { agreed: [3] })
    expect(list().map((r) => r.pr)).toEqual([3, 7])
    // A stack's layers merge with it, so they're named even when asked for already.
    other(8)
    state.below = { stack: 9, base: 'main', below: [{ pr: 3, head: 'h3', title: 'Bottom', url: '' }] }
    await expect(watch.request('c1', '/repo', 'me/app', 8, { agreed: [] })).rejects.toThrow(
      '#8 is in a GitHub stack on #3 (Bottom), so merging it merges that one with it.',
    )
  })

  it('says what a cancel took with it', async () => {
    const { gh, state, other } = fakeGitHub()
    other(3)
    state.below = { stack: null, base: 'main', below: [{ pr: 3, head: 'h3', title: 'Bottom', url: '' }] }
    const { watch } = watchWith(gh)
    const asked = await watch.request('c1', '/repo', 'me/app', 7, { agreed: [3] })
    expect(
      watch
        .cancel(asked.id)
        .map((r) => r.pr)
        .sort(),
    ).toEqual([3, 7])
  })

  it('tells of a failed check once, and again for a new failure', async () => {
    const { gh, state } = fakeGitHub()
    state.allowed = ['merge']
    state.checks = [check('Checks (Linux)', 'fail'), check('Changelog', 'pass')]
    const failed = vi.fn()
    let saved: MergeRequest[] = []
    const watch = new MergeWatch({
      gh,
      load: () => saved,
      save: (list) => (saved = list),
      method: () => null,
      setMethod: () => {},
      changed: () => {},
      ended: () => {},
      problem: () => {},
      failed,
      now: () => 0,
      exists: () => true,
    })
    await watch.request('c1', '/repo', 'me/app', 7)
    await watch.run()
    await watch.run()
    expect(failed).toHaveBeenCalledTimes(1)
    state.checks = [check('Checks (Linux)', 'fail'), check('Changelog', 'fail')]
    await watch.run()
    expect(failed).toHaveBeenCalledTimes(2)
    expect(failed.mock.calls[1]?.[0]).toMatchObject({ failed: REQUIRED })
  })

  it('judges one asked for while a pass runs in a pass right after it', async () => {
    const { gh, state, other } = fakeGitHub()
    state.allowed = ['merge']
    other(8)
    const { watch, list } = watchWith(gh)
    await watch.request('c1', '/repo', 'me/app', 7)
    const pass = watch.run()
    await watch.request('c2', '/repo', 'me/app', 8)
    await pass
    expect(list().find((r) => r.pr === 8)?.said).not.toBe('Asking GitHub about its checks.')
  })

  it('still runs the pass after one that failed', async () => {
    const { gh, other } = fakeGitHub()
    other(8)
    let fail = true
    let saved: MergeRequest[] = [request({ finishedAt: 0, status: 'merged' })]
    const watch = new MergeWatch({
      gh,
      load: () => saved,
      save: (list) => {
        // Forgetting the month-old one fails once.
        if (fail && list.length === 0) {
          fail = false
          throw new Error('disk full')
        }
        saved = list
      },
      method: () => 'merge',
      setMethod: () => {},
      changed: () => {},
      ended: () => {},
      problem: () => {},
      now: () => 40 * 24 * 60 * 60_000,
      exists: () => true,
    })
    const first = watch.run()
    const second = watch.run()
    await first.catch(() => {})
    await second
    const third = watch.run()
    const fourth = watch.run()
    await Promise.all([third, fourth])
    expect(saved).toEqual([])
  })

  it('waits a little for GitHub to catch up with the chat’s second push, then takes it as someone else’s', async () => {
    const { gh, state } = fakeGitHub()
    let now = 0
    const { watch, list } = watchWith(gh, () => now)
    await watch.request('c1', '/repo', 'me/app', 7)
    // The chat pushed bbb then ccc; GitHub still shows bbb, an older commit than its last push.
    state.view = { ...state.view, head: 'bbb' }
    state.lagging = 'bbb'
    await watch.run()
    expect(list()[0]).toMatchObject({
      status: 'waiting',
      said: 'Waiting for GitHub to catch up with this chat’s latest push.',
    })
    now = PUSH_LAG_MS
    await watch.run()
    expect(list()[0]).toMatchObject({ status: 'cancelled', said: expect.stringMatching(/^Someone else pushed/) })
  })

  it('says it can’t tell whose a push is when the folder doesn’t track the branch', () => {
    const checks = [check('Checks (Linux)', 'pass'), check('Changelog', 'pass')]
    expect(judge(request(), view({ head: 'bbb' }), checks, REQUIRED, 'unseen', 0)).toMatchObject({
      kind: 'end',
      status: 'cancelled',
      said: expect.stringMatching(/doesn’t keep track of fix-login on GitHub/),
    })
  })
})

describe('MergeWatch updating a branch that fell behind (15.8b)', () => {
  const updated = (after: string): UpdateResult => ({
    state: 'updated',
    done: { after, pushed: true, branch: 'feature', base: 'main' } as UpdateDone,
  })
  type Answer =
    UpdateResult | Error | ((stillWanted: () => boolean, fix: boolean) => UpdateResult | Promise<UpdateResult>)
  const setup = (answers: Answer[], may = true, fixes = false) => {
    const { gh, state, merged, setView } = fakeGitHub()
    state.checks = GREEN
    state.view = { ...state.view, mergeState: 'BEHIND' }
    const update = vi.fn(async (_request: MergeRequest, _branch: string, stillWanted: () => boolean, fix: boolean) => {
      const next = answers.shift()!
      if (next instanceof Error) throw next
      return typeof next === 'function' ? next(stillWanted, fix) : next
    })
    const updater = { may: vi.fn(async () => may), fixes: vi.fn(async () => fixes), update }
    const clock = { now: 0 }
    const { watch, list, methods } = watchWith(gh, () => clock.now, [], updater)
    methods['me/app'] = 'squash'
    return { watch, list, update, updater, state, merged, setView, clock }
  }
  /** A passing refusal (core/folders/update-branch.ts `UpdateLater`). */
  const later = (message: string, counts = false): Error => Object.assign(new Error(message), { later: true, counts })

  it('updates it, moves on to the commit pushed, and merges that once green', async () => {
    const { watch, list, update, merged, setView, state } = setup([updated('new1')])
    const asked = await watch.request('c1', '/repo', 'me/app', 7)
    expect(asked.updates).toBe(true)
    await watch.run()
    // GitHub showing the old commit a moment longer isn't someone else's push.
    await watch.run()
    expect(update).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ pr: 7 }),
      state.view.branch,
      expect.any(Function),
      false,
      undefined,
    )
    expect(list()[0]).toMatchObject({
      head: 'new1',
      updated: 1,
      updatedFrom: 'aaa',
      said: 'Waiting for GitHub to show the updated branch.',
    })
    expect(merged).not.toHaveBeenCalled()
    setView(7, { head: 'new1', mergeState: 'CLEAN' })
    await watch.run()
    expect(merged).toHaveBeenCalledWith('/repo', 'me/app', 7, 'new1', expect.anything())
  })

  it('stops trying after a conflict, or a refusal, saying why', async () => {
    const { watch, list, update } = setup([{ state: 'conflicts', branch: 'feature', base: 'main', files: ['a.ts'] }])
    await watch.request('c1', '/repo', 'me/app', 7)
    await watch.run()
    await watch.run()
    expect(update).toHaveBeenCalledTimes(1)
    expect(update.mock.calls[0]![3]).toBe(false)
    expect(list()[0]!.said).toBe(
      'Behind main, and updating it conflicts in a.ts. Fix them and push, and it merges once its checks pass.',
    )

    const refused = setup([new Error('feature has changes not committed. Commit or stash them first.')])
    await refused.watch.request('c1', '/repo', 'me/app', 7)
    await refused.watch.run()
    await refused.watch.run()
    expect(refused.update).toHaveBeenCalledTimes(1)
    expect(refused.list()[0]!.updateStopped).toMatch(/couldn’t update it: feature has changes not committed/)
    expect(refused.list()[0]!.you).toBe(true)
  })

  it(`gives up updating after ${MAX_UPDATES} tries`, async () => {
    const current: UpdateResult = { state: 'current', branch: 'feature', base: 'main' }
    const { watch, list, update } = setup(Array.from({ length: MAX_UPDATES + 1 }, () => current))
    await watch.request('c1', '/repo', 'me/app', 7)
    for (let i = 0; i < MAX_UPDATES + 2; i++) await watch.run()
    expect(update).toHaveBeenCalledTimes(MAX_UPDATES)
    expect(list()[0]!.updateStopped).toMatch(/after 3 updates/)
  })

  it('asks whether it may with the pull request’s branch', async () => {
    const { watch, updater, state } = setup([])
    await watch.request('c1', '/repo', 'me/app', 7)
    expect(updater.may).toHaveBeenCalledWith('c1', '/repo', state.view.branch)
  })

  it('tries again next pass, uncounted, while a chat in the folder is replying (15.8 review)', async () => {
    const busy = later('“Fix the login” is replying in this folder. Update the branch once it’s done.')
    const { watch, list, update } = setup([busy, busy, busy, busy, updated('new1')])
    await watch.request('c1', '/repo', 'me/app', 7)
    while (update.mock.calls.length < 4) await watch.run()
    expect(list()[0]!.said).toBe(
      'Behind main. It updates the branch once it can: “Fix the login” is replying in this folder. Update the branch once it’s done.',
    )
    expect(list()[0]!.updateStopped).toBeUndefined()
    expect(list()[0]!.updated).toBeUndefined()
    await watch.run()
    expect(update).toHaveBeenCalledTimes(5)
    expect(list()[0]).toMatchObject({ head: 'new1', updated: 1 })
  })

  it('counts a remote out of reach, and a push put back, towards its tries', async () => {
    const putBack: UpdateResult = {
      state: 'updated',
      done: { after: 'x', pushed: false, putBack: true, pushError: 'git push: stale info' } as UpdateDone,
    }
    const { watch, list, update } = setup([later('Couldn’t reach origin: timed out', true)])
    await watch.request('c1', '/repo', 'me/app', 7)
    // The pass asking for it starts by itself.
    await vi.waitFor(() => expect(list()[0]!.updated).toBe(1))
    expect(update).toHaveBeenCalledTimes(1)
    expect(list()[0]).toMatchObject({
      updated: 1,
      said: 'Behind main. It updates the branch once it can: Couldn’t reach origin: timed out',
    })
    update.mockImplementation(async () => putBack)
    await watch.run()
    expect(list()[0]).toMatchObject({
      updated: 2,
      head: 'aaa',
      said: 'Behind main. Its update didn’t push (git push: stale info), so the branch is back as it was.',
    })
    for (let i = 0; i < 3; i++) await watch.run()
    expect(update).toHaveBeenCalledTimes(MAX_UPDATES)
    expect(list()[0]!.updateStopped).toMatch(/after 3 updates/)
  })

  it('doesn’t push once cancelled while it updated, nor write over the cancel', async () => {
    let wanted: boolean | undefined
    const { watch, list } = setup([
      (stillWanted) => {
        watch.cancel(list()[0]!.id)
        wanted = stillWanted()
        throw later('It was cancelled before the push, so the branch is back as it was.')
      },
    ])
    await watch.request('c1', '/repo', 'me/app', 7)
    await watch.run()
    expect(wanted).toBe(false)
    expect(list()[0]).toMatchObject({ status: 'cancelled', said: 'Cancelled. It won’t merge unless you ask again.' })
  })

  it('stops waiting for GitHub to show the update after a while (15.8 review)', async () => {
    const { watch, list, merged, clock } = setup([updated('new1')])
    await watch.request('c1', '/repo', 'me/app', 7)
    await watch.run()
    clock.now = UPDATE_SHOWN_MS - 1
    await watch.run()
    expect(list()[0]!.status).toBe('waiting')
    clock.now = UPDATE_SHOWN_MS
    await watch.run()
    expect(list()[0]).toMatchObject({
      status: 'gave-up',
      said: 'GitHub still shows #7 as it was before pockagent updated it, so it stopped. Ask again to merge what’s there now.',
    })
    expect(merged).not.toHaveBeenCalled()
  })

  it('updates again once the chat pushes a fix for what stopped it (15.8 review)', async () => {
    const conflicts: UpdateResult = { state: 'conflicts', branch: 'feature', base: 'main', files: ['a.ts'] }
    const { watch, list, update, setView, state } = setup([conflicts, updated('new2')])
    await watch.request('c1', '/repo', 'me/app', 7)
    await watch.run()
    expect(list()[0]!.updateStopped).toMatch(/conflicts in a.ts/)
    // The chat fixes it and pushes; main moves on again, so it's behind once more.
    state.local = 'fix1'
    setView(7, { head: 'fix1', mergeState: 'BEHIND' })
    await watch.run()
    expect(list()[0]!.head).toBe('fix1')
    expect(list()[0]!.updateStopped).toBeUndefined()
    expect(list()[0]!.updated).toBeUndefined()
    await watch.run()
    expect(update).toHaveBeenCalledTimes(2)
    expect(list()[0]).toMatchObject({ head: 'new2', updated: 1 })
  })

  it('leaves it to you when the chat has no worktree of its own', async () => {
    const { watch, list, update } = setup([updated('new1')], false)
    const asked = await watch.request('c1', '/repo', 'me/app', 7)
    expect(asked.updates).toBeUndefined()
    await watch.run()
    expect(update).not.toHaveBeenCalled()
    expect(list()[0]!.said).toMatch(/^Behind main/)
  })
  describe('whose branch conflicts (15.9b)', () => {
    /** An update whose answer comes when the test says: the agent's rounds take minutes. */
    const later9 = () => {
      let answer!: (result: UpdateResult | Error) => void
      const promise = new Promise<UpdateResult | Error>((resolve) => (answer = resolve))
      return {
        answer,
        run: async (): Promise<UpdateResult> => {
          const result = await promise
          if (result instanceof Error) throw result
          return result
        },
      }
    }
    const fixed: UpdateResult = {
      state: 'updated',
      done: {
        after: 'new1',
        pushed: true,
        branch: 'feature',
        base: 'main',
        fixed: { rounds: 1, files: ['a.ts'] },
      } as UpdateDone,
    }

    it('has the chat fix them outside the pass, holding its place, then merges the fixed commit', async () => {
      const fix = later9()
      const { watch, list, update, merged, setView, state } = setup([() => fix.run()], true, true)
      state.view = { ...state.view, mergeState: 'DIRTY' }
      const asked = await watch.request('c1', '/repo', 'me/app', 7)
      expect(asked).toMatchObject({ updates: true, fixes: true })
      // The pass doesn't wait for the agent.
      await watch.run()
      expect(update).toHaveBeenCalledTimes(1)
      expect(update.mock.calls[0]![3]).toBe(true)
      expect(list()[0]).toMatchObject({
        said: 'It conflicts with main: the chat is fixing the conflicts, then it updates the branch.',
      })
      await watch.run()
      expect(update).toHaveBeenCalledTimes(1)
      fix.answer(fixed)
      await vi.waitFor(() => expect(list()[0]!.head).toBe('new1'))
      expect(list()[0]).toMatchObject({
        updated: 1,
        updatedFrom: 'aaa',
        said: 'The chat fixed the conflicts. Updated the branch onto main’s latest and pushed it. Waiting for its checks.',
      })
      setView(7, { head: 'new1', mergeState: 'CLEAN' })
      await watch.run()
      expect(merged).toHaveBeenCalledWith('/repo', 'me/app', 7, 'new1', expect.anything())
    })

    it('doesn’t push once cancelled while the chat fixed them, nor write over the cancel', async () => {
      const fix = later9()
      let wanted: boolean | undefined
      const { watch, list, state } = setup(
        [
          async (stillWanted) => {
            const result = await fix.run()
            wanted = stillWanted()
            return result
          },
        ],
        true,
        true,
      )
      state.view = { ...state.view, mergeState: 'DIRTY' }
      await watch.request('c1', '/repo', 'me/app', 7)
      await watch.run()
      watch.cancel(list()[0]!.id)
      fix.answer(new Error('It was cancelled before the push, so the branch is back as it was.'))
      await vi.waitFor(() => expect(list()[0]!.status).toBe('cancelled'))
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(wanted).toBeUndefined()
      expect(list()[0]).toMatchObject({ said: 'Cancelled. It won’t merge unless you ask again.' })
    })

    it('goes straight to the fix when behind, rebasing once, and stops when the fix does', async () => {
      const conflicts: UpdateResult = { state: 'conflicts', branch: 'feature', base: 'main', files: ['a.ts'] }
      const { watch, list, update } = setup(
        [{ ...conflicts, stopped: 'a.ts still has conflict markers.', rounds: 1 }],
        true,
        true,
      )
      await watch.request('c1', '/repo', 'me/app', 7)
      await watch.run()
      await vi.waitFor(() => expect(list()[0]!.updateStopped).toBeDefined())
      await watch.run()
      expect(update.mock.calls.map((call) => call[3])).toEqual([true])
      expect(list()[0]!.said).toBe(
        'Behind main, and the chat’s fix stopped: a.ts still has conflict markers. The branch is back as it was. Fix them and push, and it merges once its checks pass.',
      )
    })

    it('leaves it waiting when quitting stopped the fix, to update again at the next launch (final review)', async () => {
      const fix = later9()
      const conflicts: UpdateResult = { state: 'conflicts', branch: 'feature', base: 'main', files: ['a.ts'] }
      const { watch, list, state } = setup([() => fix.run()], true, true)
      state.view = { ...state.view, mergeState: 'DIRTY' }
      await watch.request('c1', '/repo', 'me/app', 7)
      await watch.run()
      watch.quit()
      fix.answer({ ...conflicts, stopped: 'The reply was stopped.', rounds: 1 })
      await new Promise((resolve) => setTimeout(resolve, 0))
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(list()[0]!.status).toBe('waiting')
      expect(list()[0]!.updateStopped).toBeUndefined()
      expect(list()[0]!.said).toBe(
        'It conflicts with main: the chat is fixing the conflicts, then it updates the branch.',
      )
    })

    it('doesn’t start a fix again that ended while the pass asked about others (15.9 review)', async () => {
      const fix = later9()
      const conflicts: UpdateResult = { state: 'conflicts', branch: 'feature', base: 'main', files: ['a.ts'] }
      const { watch, list, update, state } = setup([() => fix.run(), updated('again')], true, true)
      state.view = { ...state.view, mergeState: 'DIRTY' }
      // Asked first, into the same branch: the pass asks GitHub about them before #7.
      for (const pr of [1, 2, 3, 4, 5]) {
        state.others[pr] = {
          view: view({ head: `h${pr}`, url: `https://github.com/me/app/pull/${pr}`, draft: true }),
          checks: GREEN,
        }
        await watch.request('c1', '/repo', 'me/app', pr)
      }
      await watch.request('c1', '/repo', 'me/app', 7)
      await watch.run()
      expect(update).toHaveBeenCalledTimes(1)
      // The fix ends just as the next pass starts, before it gets to #7.
      fix.answer({ ...conflicts, stopped: 'a.ts still has conflict markers.', rounds: 1 })
      await watch.run()
      await watch.run()
      expect(update).toHaveBeenCalledTimes(1)
      expect(list().find((r) => r.pr === 7)!.updateStopped).toMatch(/the chat’s fix stopped/)
    })

    it('doesn’t say the chat fixes them when no chat can, nor update a conflict', async () => {
      const { watch, list, update, state } = setup([])
      state.view = { ...state.view, mergeState: 'DIRTY' }
      const asked = await watch.request('c1', '/repo', 'me/app', 7)
      expect(asked).toMatchObject({ updates: true })
      expect(asked.fixes).toBeUndefined()
      await watch.run()
      expect(update).not.toHaveBeenCalled()
      expect(list()[0]!.said).toBe(
        'It conflicts with main. Fix the conflicts and push, and it merges once its checks pass.',
      )
    })

    it('fixes a conflict whose checks never started, rather than wait for them for an hour (15.9 review)', async () => {
      const fix = later9()
      const { watch, update, state } = setup([() => fix.run()], true, true)
      state.view = { ...state.view, mergeState: 'DIRTY' }
      state.checks = []
      await watch.request('c1', '/repo', 'me/app', 7)
      await watch.run()
      expect(update.mock.calls.map((call) => call[3])).toEqual([true])
    })

    it('leaves it to you when the chat has no worktree of its own', async () => {
      const { watch, list, update, state } = setup([], false)
      state.view = { ...state.view, mergeState: 'DIRTY' }
      await watch.request('c1', '/repo', 'me/app', 7)
      await watch.run()
      expect(update).not.toHaveBeenCalled()
      expect(list()[0]!.said).toBe(
        'It conflicts with main. Fix the conflicts and push, and it merges once its checks pass.',
      )
    })
  })
})

describe('MergeWatch restacking a chain’s top (15.10a)', () => {
  const restacked = (after: string): UpdateResult => ({
    state: 'updated',
    done: { after, pushed: true, branch: 'feature', base: 'main', past: { pr: 3 } } as UpdateDone,
  })
  /** #7 on #3 (chain-a), asked from the chat's own worktree; #3 green and merging first. */
  const setup = (answers: (UpdateResult | Error)[], may = true) => {
    const { gh, state, merged, other, setView } = fakeGitHub()
    state.allowed = ['squash']
    state.checks = GREEN
    state.view = view({ base: 'chain-a' })
    other(3)
    state.below = { stack: null, base: 'main', below: [{ pr: 3, head: 'h3', title: 'Bottom', url: '' }] }
    const update = vi.fn<NonNullable<Updater>['update']>(async () => {
      const next = answers.shift()!
      if (next instanceof Error) throw next
      return next
    })
    const updater = { may: vi.fn(async () => may), fixes: vi.fn(async () => false), update }
    const { watch, list } = watchWith(gh, () => 0, [], updater)
    return { watch, list, update, state, merged, setView, gh }
  }
  type Updater = ConstructorParameters<typeof MergeWatch>[0]['updater']
  /** Asks for #7, merges #3 below it by squash, and has GitHub move #7 onto main. */
  const belowMerged = async ({ watch, merged, setView, state }: ReturnType<typeof setup>) => {
    await watch.request('c1', '/repo', 'me/app', 7, { agreed: [3] })
    await watch.run()
    expect(merged.mock.calls.map((call) => call[2])).toEqual([3])
    setView(7, { base: 'main' })
    state.contains = false
  }

  it('restacks itself past the one below’s old commits, then merges once those are gone', async () => {
    const chain = setup([restacked('new1')])
    const { watch, list, update, merged, setView } = chain
    await belowMerged(chain)
    expect(list()[1]).toMatchObject({ restacks: true })
    expect(list()[1]!.updates).toBeUndefined()
    await watch.run()
    expect(update).toHaveBeenCalledTimes(1)
    expect(update.mock.calls[0]!.slice(3)).toEqual([false, { sha: 'h3', pr: 3 }])
    expect(list()[1]).toMatchObject({
      head: 'new1',
      updated: 1,
      said: 'Restacked the branch onto main’s latest, leaving out #3’s commits, and pushed it. Waiting for its checks.',
    })
    // On its own from here, so the card stops saying it restacks; GitHub showing the old commit a
    // moment longer isn't a reason to restack again, nor someone else's push.
    expect(list()[1]!.after).toBeUndefined()
    await watch.run()
    expect(list()[1]).toMatchObject({ status: 'waiting', head: 'new1' })
    setView(7, { head: 'new1' })
    await watch.run()
    expect(update).toHaveBeenCalledTimes(1)
    expect(merged.mock.calls.map((call) => call[2])).toEqual([3, 7])
    expect(list()[1]).toMatchObject({ status: 'merged', head: 'new1' })
    expect(list()[1]!.after).toBeUndefined()
  })

  it('takes the chat’s own push made while the one below waited, and restacks that', async () => {
    const chain = setup([restacked('new2')])
    const { watch, update, setView, state } = chain
    await belowMerged(chain)
    setView(7, { head: 'bbb' })
    state.local = 'bbb'
    await watch.run()
    expect(update.mock.calls[0]![0]).toMatchObject({ head: 'bbb' })
  })

  it('leaves it to a person when someone else pushed, it can’t restack, or GitHub says why not', async () => {
    const chain = setup([])
    const { watch, list, update, setView, state } = chain
    await belowMerged(chain)
    setView(7, { head: 'theirs' })
    await watch.run()
    expect(list()[1]!.said).toBe(
      '#3 was squashed or rebased into main, so this branch still has its old commits. Restack it (Restack onto main, in its pull request chip) and it merges once its checks pass.',
    )
    expect(list()[1]!.you).toBe(true)
    state.restack = {
      refused: '#3 merged into release, not main, so leaving its commits out would leave release’s out too.',
    }
    await watch.run()
    expect(list()[1]!.said).toMatch(/and pockagent can’t restack it: #3 merged into release/)
    expect(list()[1]!.you).toBe(true)
    expect(update).not.toHaveBeenCalled()
  })

  it('doesn’t restack a chain asked from a folder that isn’t the chat’s own worktree', async () => {
    const chain = setup([], false)
    const { watch, list, update } = chain
    await belowMerged(chain)
    expect(list()[1]!.restacks).toBeUndefined()
    await watch.run()
    expect(update).not.toHaveBeenCalled()
    expect(list()[1]!.said).toMatch(/Restack it \(Restack onto main/)
  })
})
