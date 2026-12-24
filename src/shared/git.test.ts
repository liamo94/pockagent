import { describe, expect, it } from 'vitest'
import { branchNameProblem, checksOf, pullRequestStack, pullRequestStatus } from './git'
import type { PullRequestInfo } from './github'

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
})

describe('checksOf', () => {
  it('is failing when any check failed, pending while any runs, passing when all did', () => {
    expect(checksOf([])).toBeNull()
    expect(checksOf(undefined)).toBeNull()
    expect(checksOf([{ status: 'COMPLETED', conclusion: 'SUCCESS' }, { state: 'SUCCESS' }])).toBe('passing')
    expect(checksOf([{ status: 'COMPLETED', conclusion: 'SKIPPED' }])).toBe('passing')
    expect(
      checksOf([
        { status: 'IN_PROGRESS', conclusion: '' },
        { status: 'COMPLETED', conclusion: 'SUCCESS' },
      ]),
    ).toBe('pending')
    expect(checksOf([{ state: 'PENDING' }])).toBe('pending')
    expect(checksOf([{ status: 'IN_PROGRESS' }, { status: 'COMPLETED', conclusion: 'FAILURE' }])).toBe('failing')
    expect(checksOf([{ state: 'ERROR' }])).toBe('failing')
  })
})

describe('pullRequestStatus', () => {
  it('says what GitHub says', () => {
    expect(pullRequestStatus(pr(1, 'a', 'main', { checks: 'failing' }))).toBe('open, checks failing')
    expect(pullRequestStatus(pr(1, 'a', 'main', { draft: true }))).toBe('draft')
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
