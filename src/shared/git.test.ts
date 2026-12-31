import { describe, expect, it } from 'vitest'
import {
  committedReply,
  conflictLine,
  pullOfferText,
  type ConflictReport,
  type PullOffer,
  branchNameProblem,
  checksLine,
  checksNoticeText,
  checksSummary,
  pullRequestStack,
  pullRequestStatus,
  updatedText,
  updateSaid,
  type UpdateDone,
} from './git'
import type { CheckBucket, PullRequestCheck, PullRequestInfo } from './github'

const pr = (number: number, head: string, base: string, more: Partial<PullRequestInfo> = {}): PullRequestInfo => ({
  number,
  title: `PR ${number}`,
  url: `https://github.com/me/app/pull/${number}`,
  state: 'OPEN',
  draft: false,
  base,
  head,
  fork: false,
  checks: null,
  ...more,
})

describe('pullRequestStack', () => {
  const a = pr(1, 'a', 'main')
  const b = pr(2, 'b', 'a')
  const c = pr(3, 'c', 'b')
  const other = pr(4, 'x', 'main')

  it('is just the one when nothing stacks on it', () => {
    expect(pullRequestStack(other, [a, b, c, other])).toEqual([other])
  })

  it('lists the ones below and above, bottom first, from anywhere in the stack', () => {
    for (const current of [a, b, c])
      expect(pullRequestStack(current, [c, other, a, b]).map((p) => p.number)).toEqual([1, 2, 3])
  })

  it('leaves out a fork’s branch that happens to share a name', () => {
    const fork = pr(5, 'a', 'main', { fork: true })
    expect(pullRequestStack(b, [fork]).map((p) => p.number)).toEqual([2])
  })

  it('stops at a loop rather than going round it', () => {
    const x = pr(6, 'p', 'q')
    const y = pr(7, 'q', 'p')
    expect(pullRequestStack(x, [x, y]).map((p) => p.number)).toEqual([7, 6])
  })

  it('shows nothing open on top of a merged one', () => {
    const merged = { ...a, state: 'MERGED' as const }
    expect(pullRequestStack(merged, [b])).toEqual([merged])
  })

  it('ends at the default branch: one from main into release is neither below nor above', () => {
    const release = pr(8, 'main', 'release')
    expect(pullRequestStack(other, [other, release], 'main').map((p) => p.number)).toEqual([4])
    expect(pullRequestStack(release, [other, release], 'main').map((p) => p.number)).toEqual([8])
  })
})

const check = (name: string, bucket: CheckBucket, required = false): PullRequestCheck => ({
  name,
  workflow: 'CI',
  bucket,
  required,
  link: '',
})

describe('checksSummary', () => {
  it('counts only the required checks when there are some', () => {
    expect(checksSummary([])).toBeNull()
    expect(checksSummary(undefined)).toBeNull()
    // pockagent's own pull requests: the macOS job cancelled, or failing, isn't required.
    const linux = check('Checks (Linux)', 'pass', true)
    expect(checksSummary([linux, check('Tests (macOS)', 'cancel')])).toBe('passing')
    expect(checksSummary([linux, check('Tests (macOS)', 'fail')])).toBe('passing')
    expect(checksSummary([linux, check('Changelog', 'pending', true)])).toBe('pending')
    expect(checksSummary([check('Changelog', 'pending', true), check('Checks (Linux)', 'fail', true)])).toBe('failing')
    // A required check cancelled can't pass.
    expect(checksSummary([linux, check('Changelog', 'cancel', true)])).toBe('failing')
  })

  it('counts every check that started when none is required, but not a cancelled one', () => {
    expect(checksSummary([check('a', 'pass'), check('b', 'skipping')])).toBe('passing')
    expect(checksSummary([check('a', 'pass'), check('b', 'cancel')])).toBe('passing')
    expect(checksSummary([check('a', 'pending'), check('b', 'pass')])).toBe('pending')
    expect(checksSummary([check('a', 'pending'), check('b', 'fail')])).toBe('failing')
  })
})

describe('checksLine', () => {
  it('says how the counted ones are going, then names other checks that failed', () => {
    expect(checksLine([])).toBe('')
    expect(
      checksLine([
        check('Checks (Linux)', 'pass', true),
        check('Changelog', 'pass', true),
        check('Tests (macOS)', 'cancel'),
      ]),
    ).toBe('2 required checks passing · Tests (macOS) cancelled')
    expect(checksLine([check('a', 'fail')])).toBe('1 check failing')
    expect(checksLine([check('a', 'pass', true), check('b', 'fail')])).toBe('1 required check passing · b failed')
  })
})

describe('checksNoticeText', () => {
  it('says passed, or which failed', () => {
    const notice = { head: 'a', link: '', failed: [] as string[] }
    expect(checksNoticeText(518, { ...notice, checks: 'passing' })).toBe('#518’s checks passed')
    expect(checksNoticeText(518, { ...notice, checks: 'failing', failed: ['Check'] })).toBe('#518: Check failed')
    expect(checksNoticeText(518, { ...notice, checks: 'failing', failed: ['Lint', 'a', 'b'] })).toBe(
      '#518: Lint and 2 more failed',
    )
    expect(checksNoticeText(518, { ...notice, checks: 'failing' })).toBe('#518’s checks failed')
  })
})

describe('pullRequestStatus', () => {
  it('says what GitHub says', () => {
    expect(pullRequestStatus(pr(1, 'a', 'main', { checks: 'failing' }))).toBe('open, checks failing')
    expect(pullRequestStatus(pr(1, 'a', 'main', { draft: true }))).toBe('draft')
    expect(pullRequestStatus(pr(1, 'a', 'main', { checks: 'passing', conflicts: true }))).toBe(
      'open, conflicts with main, checks passing',
    )
    expect(pullRequestStatus(pr(1, 'a', 'main', { state: 'MERGED', checks: 'passing' }))).toBe('merged')
  })
})

describe('branchNameProblem', () => {
  it('takes what git takes', () => {
    for (const ok of ['feature', 'liam/git-branches', 'fix-12.3', 'a_b']) expect(branchNameProblem(ok), ok).toBeNull()
    for (const bad of [
      '',
      'two words',
      '-f',
      'a..b',
      'a:b',
      'a~1',
      'a^',
      'x.lock',
      'a/',
      '/a',
      'a//b',
      '@',
      'a@{1}',
      'a?',
    ])
      expect(branchNameProblem(bad), bad).not.toBeNull()
  })
})

describe('pullOfferText', () => {
  const offer = (more: Partial<PullOffer> = {}): PullOffer => ({
    id: 'o',
    branch: 'main',
    upstream: 'origin/main',
    incoming: 3,
    replay: [{ sha: 'a', subject: 'A' }],
    replaying: 1,
    leftOut: [],
    leavingOut: 0,
    merges: false,
    alsoOn: [],
    uncommitted: [],
    ...more,
  })

  it('says who fixes a conflict: this chat’s agent, another chat’s, or nobody (Review 3)', () => {
    const fixer = { chatId: 'c1', title: 'Menu work' }
    expect(pullOfferText(offer({ fixer }), 'c1')).toBe(
      'main and origin/main have both moved on, with 3 new commits there. Rebase replays your commit here on top: “A”. If it conflicts, this chat’s agent fixes the conflicts, and Abort stops it.',
    )
    expect(pullOfferText(offer({ fixer }), 'c2')).toContain('If it conflicts, “Menu work”’s agent fixes')
    expect(pullOfferText(offer())).toContain('If it conflicts, it stops and changes nothing.')
  })

  it('names the files not committed instead of offering a rebase that would refuse (Review 3)', () => {
    expect(pullOfferText(offer({ uncommitted: ['a.ts', 'b.ts', 'c.ts', 'd.ts'] }))).toBe(
      'main and origin/main have both moved on, with 3 new commits there. To rebase, commit or stash your changes to a.ts, b.ts, c.ts and 1 more first, then pull again.',
    )
  })
})

describe('conflictLine', () => {
  const report: ConflictReport = {
    outcome: 'fixed',
    branch: 'feat',
    base: 'main',
    files: ['a.ts'],
    rounds: 1,
    said: '',
    cost: null,
  }
  it('says whether it was pushed, and when Undo put it back (Review 3)', () => {
    expect(conflictLine({ ...report, pushed: true })).toBe('Fixed conflicts in a.ts and pushed')
    expect(conflictLine({ ...report, pushed: false })).toBe('Fixed conflicts in a.ts, not pushed')
    expect(conflictLine({ ...report, pushed: true, undone: true })).toBe(
      'Fixed conflicts in a.ts, then undone: feat is back as it was',
    )
    expect(conflictLine(report)).toBe('Fixed conflicts in a.ts')
  })
})

describe('updatedText', () => {
  const done: UpdateDone = {
    id: 'u',
    folder: '/repo',
    branch: 'feature',
    remote: 'origin',
    upstream: 'feature',
    base: 'main',
    onto: 'a'.repeat(40),
    before: 'b'.repeat(40),
    after: 'c'.repeat(40),
    remoteBefore: 'b'.repeat(40),
    replayed: 3,
    unpushed: 0,
    pushed: true,
  }
  it('says when commits nobody had pushed went too (15.8 review)', () => {
    expect(updatedText({ ...done, unpushed: 1 })).toBe(
      'Moved feature’s 3 commits onto main’s latest and pushed them, 1 of them for the first time.',
    )
    expect(updatedText({ ...done, replayed: 1, unpushed: 1 })).toBe(
      'Moved feature’s commit onto main’s latest and pushed it, for the first time.',
    )
  })
  it('says how an update with the chat’s fix ended, for its report (15.9)', () => {
    const fixed = { ...done, replayed: 1, fixed: { rounds: 1, files: ['a.ts'] } }
    expect(updateSaid({ state: 'updated', done: fixed })).toBe(
      'Fixed conflicts in a.ts and moved feature’s commit onto main’s latest and pushed it.',
    )
    expect(updateSaid({ state: 'updated', done: { ...fixed, pushed: false, putBack: true, pushError: 'no' } })).toBe(
      'Fixed the conflicts, but the push failed (no), so feature is back as it was.',
    )
    expect(
      updateSaid({ state: 'conflicts', branch: 'feature', base: 'main', files: ['a.ts'], stopped: 'It stopped.' }),
    ).toBe('It stopped. feature is back as it was.')
    expect(updateSaid({ state: 'current', branch: 'feature', base: 'main' })).toBe('')
  })
  it('says a restack left the old commits below out (15.10a)', () => {
    expect(updatedText({ ...done, replayed: 1, past: { pr: 3 } })).toBe(
      'Moved feature’s commit onto main’s latest, leaving out #3’s old commits, and pushed it.',
    )
  })
  it('says what moved and whether it went to the remote', () => {
    expect(updatedText(done)).toBe('Moved feature’s 3 commits onto main’s latest and pushed them.')
    expect(updatedText({ ...done, replayed: 1 })).toBe('Moved feature’s commit onto main’s latest and pushed it.')
    expect(updatedText({ ...done, pushed: false, pushError: 'git push: stale info' })).toBe(
      'Moved feature’s 3 commits onto main’s latest, but the push failed: git push: stale info',
    )
    expect(updatedText({ ...done, pushed: false, upstream: null, remoteBefore: null })).toBe(
      'Moved feature’s 3 commits onto main’s latest. feature isn’t on origin, so nothing was pushed.',
    )
  })
})

describe('committedReply', () => {
  const state = {
    branch: 'fix',
    base: 'main',
    remote: 'origin',
    ahead: 1,
    uncommitted: [] as string[],
    committed: true,
  }
  it('is null while the reply has files to commit, or with no answer', () => {
    expect(committedReply({ ...state, uncommitted: ['a.ts'] })).toBeNull()
    expect(committedReply(null)).toBeNull()
    // Nothing to commit because the files were thrown away, not committed.
    expect(committedReply({ ...state, committed: false })).toBeNull()
  })

  it('offers Push only when the branch has commits its remote doesn’t', () => {
    expect(committedReply(state)).toEqual({ next: 'push' })
    expect(committedReply({ ...state, ahead: null })).toEqual({ next: 'push' })
    expect(committedReply({ ...state, ahead: 0 })).toEqual({ next: null })
    expect(committedReply({ ...state, remote: null })).toEqual({ next: null })
    expect(committedReply({ ...state, branch: null })).toEqual({ next: null })
  })

  it('offers a pull request for commits on the default branch, which pockagent doesn’t push', () => {
    expect(committedReply({ ...state, branch: 'main' })).toEqual({ next: 'pull-request' })
    expect(committedReply({ ...state, branch: 'main', ahead: 0 })).toEqual({ next: null })
    expect(committedReply({ ...state, branch: 'main', ahead: null })).toEqual({ next: null })
  })
})
