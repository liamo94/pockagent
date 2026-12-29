import { describe, expect, it, vi } from 'vitest'
import type { CheckBucket, PullRequestCheck } from '@shared/github'
import type { MergeMethod, MergeRequest } from '@shared/merges'
import type { GhAnswer } from '@shared/settled'
import {
  judge,
  MergeWatch,
  MISSING_CHECK_MS,
  NO_CHECKS_WAIT_MS,
  type MergeDone,
  type MergeGitHub,
  type PullRequestState,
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
    expect(judge(request(), view({ mergeState: 'UNSTABLE' }), checks, REQUIRED, 'aaa', 0)).toEqual({
      kind: 'merge',
      checks: REQUIRED,
    })
  })

  it('waits while a required check runs or has failed, naming it', () => {
    const running = [check('Checks (Linux)', 'pending'), check('Changelog', 'pass')]
    expect(judge(request(), view({ mergeState: 'BLOCKED' }), running, REQUIRED, null, 0)).toMatchObject({
      kind: 'wait',
      said: 'Waiting for Checks (Linux).',
    })
    const failed = [check('Checks (Linux)', 'fail'), check('Changelog', 'cancel')]
    expect(judge(request(), view(), failed, REQUIRED, null, 0)).toMatchObject({
      kind: 'wait',
      said: 'Checks (Linux) and Changelog failed. It merges once they pass.',
    })
  })

  it('gives up on a required check that never starts, after an hour', () => {
    const checks = [check('Checks (Linux)', 'pass')]
    const first = judge(request(), view(), checks, REQUIRED, null, 1000)
    expect(first).toMatchObject({ kind: 'wait', said: 'Waiting for Changelog to start.', missingSince: 1000 })
    const later = judge(request({ missingSince: 1000 }), view(), checks, REQUIRED, null, 1000 + MISSING_CHECK_MS)
    expect(later).toMatchObject({ kind: 'end', status: 'gave-up' })
  })

  it('with nothing required, waits for every check that started, and a little for some to start', () => {
    expect(judge(request(), view(), [check('a', 'pass'), check('b', 'pending')], [], null, 0)).toMatchObject({
      kind: 'wait',
      checks: ['a', 'b'],
    })
    expect(judge(request(), view(), [check('a', 'pass'), check('b', 'skipping')], [], null, 0)).toEqual({
      kind: 'merge',
      checks: ['a'],
    })
    expect(judge(request(), view(), [], [], null, 0)).toMatchObject({ kind: 'wait' })
    expect(judge(request(), view(), [], [], null, NO_CHECKS_WAIT_MS)).toMatchObject({ kind: 'merge' })
  })

  it('cancels on someone else’s push, and moves on to a commit from the chat’s own folder', () => {
    const checks = [check('Checks (Linux)', 'pass'), check('Changelog', 'pass')]
    expect(judge(request(), view({ head: 'bbb' }), checks, REQUIRED, 'aaa', 0)).toMatchObject({
      kind: 'end',
      status: 'cancelled',
    })
    expect(judge(request(), view({ head: 'bbb' }), checks, REQUIRED, 'bbb', 0)).toMatchObject({
      kind: 'wait',
      head: 'bbb',
      said: 'A new commit from this chat: waiting for its checks.',
    })
  })

  it('says what else it waits for: a draft, a review, an update, conflicts', () => {
    const green = [check('Checks (Linux)', 'pass'), check('Changelog', 'pass')]
    const said = (pr: Partial<PullRequestState>) => {
      const verdict = judge(request(), view(pr), green, REQUIRED, null, 0)
      return verdict.kind === 'wait' ? verdict.said : verdict.kind
    }
    expect(said({ draft: true })).toMatch(/draft/)
    expect(said({ mergeState: 'BLOCKED', review: 'REVIEW_REQUIRED' })).toBe('Waiting for a review.')
    expect(said({ mergeState: 'BEHIND' })).toMatch(/^Behind main/)
    expect(said({ mergeState: 'DIRTY' })).toMatch(/conflicts with main/)
    expect(said({ mergeState: 'UNKNOWN' })).toMatch(/Waiting for GitHub/)
  })

  it('ends when GitHub says merged or closed', () => {
    expect(judge(request(), view({ state: 'MERGED' }), [], REQUIRED, null, 0)).toMatchObject({ status: 'merged' })
    expect(judge(request(), view({ state: 'CLOSED' }), [], REQUIRED, null, 0)).toMatchObject({ status: 'cancelled' })
  })
})

/** A fake GitHub, whose answers a test changes between passes. */
function fakeGitHub() {
  const state = {
    view: view(),
    checks: [check('Checks (Linux)', 'pending'), check('Changelog', 'pass')] as PullRequestCheck[],
    required: REQUIRED,
    allowed: ['merge', 'squash'] as MergeMethod[],
    local: null as string | null,
    merge: { ok: true, value: 'merged' } as GhAnswer<MergeDone>,
  }
  const ok = <T>(value: T): GhAnswer<T> => ({ ok: true, value })
  const merged = vi.fn<MergeGitHub['merge']>(async () => {
    if (state.merge.ok) state.view = { ...state.view, state: 'MERGED' }
    return state.merge
  })
  const gh: MergeGitHub = {
    view: async () => ok(state.view),
    checks: async () => ok(state.checks),
    required: async () => ok(state.required),
    methods: async () => ok({ allowed: state.allowed, preferred: 'merge' as MergeMethod }),
    merge: merged,
    localHead: async () => state.local,
  }
  return { gh, state, merged }
}

function watchWith(gh: MergeGitHub, now = () => 0) {
  let saved: MergeRequest[] = []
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
  })
  return { watch, ended, methods, list: () => saved }
}

describe('MergeWatch', () => {
  it('asks the method once, waits for the checks, then merges the commit that went green', async () => {
    const { gh, state, merged } = fakeGitHub()
    const { watch, ended, methods, list } = watchWith(gh)
    const asked = await watch.request('c1', '/repo', 'me/app', 7)
    expect(asked.askMethod).toEqual({ allowed: ['merge', 'squash'], preferred: 'merge' })
    await watch.run()
    expect(list()[0]).toMatchObject({ status: 'waiting', said: 'Waiting for Checks (Linux).', checks: REQUIRED })
    state.checks = [check('Checks (Linux)', 'pass'), check('Changelog', 'pass')]
    await watch.run()
    // Green, but no method yet: it doesn't pick one for you.
    expect(merged).not.toHaveBeenCalled()
    expect(list()[0]?.said).toBe('Its checks passed. Pick how to merge it.')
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
})
