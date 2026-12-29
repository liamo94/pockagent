import { describe, expect, it, vi } from 'vitest'
import type { GhAnswer } from '@shared/settled'
import { mergedBelow, restackFrom, restackOf } from './restack'

const ok = (value: string): GhAnswer<string> => ({ ok: true, value })

/** #3 as GitHub's GraphQL gives it: merged into main, head h3, and the force-pushes before that. */
function heads(change: Record<string, unknown> = {}, pushes: [string, string][] = []): string {
  return JSON.stringify({
    data: {
      repository: {
        pullRequest: {
          state: 'MERGED',
          baseRefName: 'main',
          headRefOid: 'h3',
          mergeCommit: { oid: 'm3' },
          timelineItems: {
            nodes: pushes.map(([before, after]) => ({ beforeCommit: { oid: before }, afterCommit: { oid: after } })),
          },
          ...change,
        },
      },
    },
  })
}

/**
 * A fake `gh`: GraphQL answers `graphql`; a compare of `sha...head` is "ahead" when `head` has
 * `sha` (`has[head]` lists them), else "diverged"; `pr list` answers `list`.
 */
function fakeGh(graphql: string | string[], has: Record<string, string[]>, list = '[]') {
  const answers = [graphql].flat()
  return vi.fn(async (args: string[]): Promise<GhAnswer<string>> => {
    if (args[1] === 'graphql') return ok(answers.length > 1 ? answers.shift()! : answers[0]!)
    if (args[0] === 'pr') return ok(list)
    const [sha, head] = args[1]!.split('/compare/')[1]!.split('...') as [string, string]
    if (sha === 'gone') return { ok: false, problem: 'failed', message: 'HTTP 404: Not Found' }
    return ok(has[head]?.includes(sha) ? 'ahead' : 'diverged')
  })
}

describe('restackFrom (15.10a)', () => {
  it('takes the newest of the one below’s heads that the branch has: its last, or one a force-push replaced', async () => {
    const base = { main: ['m3'] }
    expect(await restackFrom(fakeGh(heads(), { ...base, top: ['h3'] }), 'me/app', 3, 'top', 'main')).toEqual({
      ok: true,
      value: { past: 'h3', below: 3 },
    })
    // Cut from #3 before a review fix: its head then is the first push's before.
    const pushes: [string, string][] = [
      ['old1', 'old2'],
      ['old2', 'h3'],
    ]
    const gh = fakeGh(heads({}, pushes), { ...base, top: ['old1'] })
    expect(await restackFrom(gh, 'me/app', 3, 'top', 'main')).toEqual({ ok: true, value: { past: 'old1', below: 3 } })
    // Asked newest first, so it stops at the first it has.
    const asked = gh.mock.calls.map(([args]) => args[1]).filter((path) => path?.includes('...top'))
    expect(asked.map((path) => path!.split('/compare/')[1])).toEqual(['h3...top', 'old2...top', 'old1...top'])
  })

  it('says none once the branch has none of them: restacked already', async () => {
    expect(await restackFrom(fakeGh(heads(), { main: ['m3'] }), 'me/app', 3, 'top', 'main')).toEqual({
      ok: true,
      value: { none: true },
    })
    // A head GitHub no longer has is one the branch doesn't either.
    const gone = fakeGh(heads({}, [['gone', 'h3']]), { main: ['m3'] })
    expect(await restackFrom(gone, 'me/app', 3, 'top', 'main')).toEqual({ ok: true, value: { none: true } })
  })

  it('refuses when the one below merged elsewhere, or its merge isn’t in the base', async () => {
    const elsewhere = await restackFrom(
      fakeGh(heads({ baseRefName: 'release' }), { top: ['h3'] }),
      'me/app',
      3,
      'top',
      'main',
    )
    expect(elsewhere).toEqual({
      ok: true,
      value: {
        refused: '#3 merged into release, not main, so leaving its commits out would leave release’s out too.',
      },
    })
    const notIn = await restackFrom(fakeGh(heads(), { top: ['h3'] }), 'me/app', 3, 'top', 'main')
    expect(notIn).toEqual({ ok: true, value: { refused: '#3’s merge isn’t in main any more.' } })
    const open = await restackFrom(fakeGh(heads({ state: 'OPEN' }), {}), 'me/app', 3, 'top', 'main')
    expect(open).toEqual({ ok: true, value: { refused: '#3 hasn’t merged.' } })
  })

  it('passes on gh’s failure, and an answer it can’t read', async () => {
    const offline = vi.fn(async (): Promise<GhAnswer<string>> => ({
      ok: false,
      problem: 'offline',
      message: 'no network',
    }))
    expect(await restackFrom(offline, 'me/app', 3, 'top', 'main')).toEqual({
      ok: false,
      problem: 'offline',
      message: 'no network',
    })
    expect(await restackFrom(fakeGh('{}', {}), 'me/app', 3, 'top', 'main')).toMatchObject({ ok: false })
  })
})

describe('mergedBelow (15.10a)', () => {
  const moved = (
    nodes: ({ previousRefName: string; currentRefName: string } | { oldBase: string; newBase: string })[],
  ) => JSON.stringify({ data: { repository: { pullRequest: { baseRefName: 'main', timelineItems: { nodes } } } } })

  it('finds the merged pull request from the branch its base was last moved from', async () => {
    const gh = fakeGh(
      moved([
        { previousRefName: 'main', currentRefName: 'chain-x' },
        // GitHub's own move, when the branch below was deleted after it merged.
        { oldBase: 'chain-a', newBase: 'main' },
      ]),
      {},
      JSON.stringify([
        { number: 9, isCrossRepository: true },
        { number: 3, isCrossRepository: false },
      ]),
    )
    expect(await mergedBelow(gh, 'me/app', 7, 'main')).toEqual({ ok: true, value: 3 })
    const list = gh.mock.calls.find(([args]) => args[0] === 'pr')![0]
    expect(list).toEqual(expect.arrayContaining(['--head', 'chain-a', '--base', 'main', '--state', 'merged']))
  })

  it('says none when its base never moved to where it goes now', async () => {
    const gh = fakeGh(moved([{ previousRefName: 'main', currentRefName: 'chain-x' }]), {})
    expect(await mergedBelow(gh, 'me/app', 7, 'main')).toEqual({ ok: true, value: null })
    expect(gh.mock.calls.some(([args]) => args[0] === 'pr')).toBe(false)
  })
})

describe('restackOf (15.10a)', () => {
  it('asks GitHub once a commit, and again once the branch moves', async () => {
    const moved = JSON.stringify({
      data: {
        repository: {
          pullRequest: {
            baseRefName: 'main',
            timelineItems: { nodes: [{ previousRefName: 'chain-a', currentRefName: 'main' }] },
          },
        },
      },
    })
    const gh = fakeGh([moved, heads()], { main: ['m3'], top1: ['h3'] }, JSON.stringify([{ number: 3 }]))
    const graphql = () => gh.mock.calls.filter(([args]) => args[1] === 'graphql').length
    expect(await restackOf(gh, 'me/restack-of', 7, 'top1', 'main')).toEqual({
      ok: true,
      value: { past: 'h3', below: 3 },
    })
    expect(graphql()).toBe(2)
    await restackOf(gh, 'me/restack-of', 7, 'top1', 'main')
    expect(graphql()).toBe(2)
    // Restacked: a new commit, without #3's.
    gh.mockClear()
    expect(await restackOf(gh, 'me/restack-of', 7, 'top2', 'main')).toEqual({ ok: true, value: { none: true } })
    expect(graphql()).toBeGreaterThan(0)
  })
})
