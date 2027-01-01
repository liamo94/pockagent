import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { lastPush, mergeGitHub, pushedFrom } from './merge-github'

/**
 * A fake `gh` that answers by what it's asked: each case is a pattern its arguments match and what
 * it prints, or `!message` to fail with that on stderr. Every call is logged.
 */
function fakeGh(cases: [string, string][]) {
  const dir = mkdtempSync(join(tmpdir(), 'merge-gh-'))
  const lines = cases.map(([pattern, out], i) => {
    writeFileSync(join(dir, `out${i}`), out.replace(/^!/, ''))
    const print = out.startsWith('!') ? `cat '${dir}/out${i}' >&2; exit 1` : `cat '${dir}/out${i}'`
    return `  *'${pattern}'*) ${print};;`
  })
  const gh = join(dir, 'gh')
  writeFileSync(gh, `#!/bin/sh\necho "$*" >> '${dir}/calls'\ncase "$*" in\n${lines.join('\n')}\nesac\n`, {
    mode: 0o755,
  })
  return { dir, github: mergeGitHub(async () => gh), calls: () => readFileSync(join(dir, 'calls'), 'utf8') }
}

describe('mergeGitHub', () => {
  it('reads the required checks from rulesets and branch protection, once in a while', async () => {
    const rules = [
      { type: 'deletion' },
      { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'Checks (Linux)' }] } },
    ]
    const { dir, github, calls } = fakeGh([
      ['rules/branches/main', JSON.stringify(rules)],
      ['branches/main', JSON.stringify({ required_status_checks: { contexts: ['Changelog', 'Checks (Linux)'] } })],
    ])
    expect(await github.required(dir, 'me/app', 'main')).toEqual({ ok: true, value: ['Checks (Linux)', 'Changelog'] })
    await github.required(dir, 'me/app', 'main')
    expect(calls().match(/rules\/branches/g)).toHaveLength(1)
  })

  it('allows only the methods both the repo and its rules allow, with yours first when it’s one', async () => {
    const repo = {
      mergeCommitAllowed: true,
      squashMergeAllowed: true,
      rebaseMergeAllowed: true,
      viewerDefaultMergeMethod: 'REBASE',
    }
    const rules = [{ type: 'pull_request', parameters: { allowed_merge_methods: ['merge', 'squash'] } }]
    const { dir, github } = fakeGh([
      ['repo view', JSON.stringify(repo)],
      ['rules/branches', JSON.stringify(rules)],
    ])
    expect(await github.methods(dir, 'me/app', 'main')).toEqual({
      ok: true,
      value: { allowed: ['merge', 'squash'], preferred: null },
    })
  })

  it('merges through the REST API with the commit, and falls back to the merge queue', async () => {
    const plain = fakeGh([['pulls/7/merge', '{"merged":true}']])
    expect(await plain.github.merge(plain.dir, 'me/app', 7, 'abc123', 'squash')).toEqual({ ok: true, value: 'merged' })
    expect(plain.calls()).toContain('api -X PUT repos/me/app/pulls/7/merge -f sha=abc123 -f merge_method=squash')
    const queue = fakeGh([
      ['pulls/7/merge', '!gh: Changes must be made through the merge queue (HTTP 405)'],
      ['pr merge 7', ''],
    ])
    expect(await queue.github.merge(queue.dir, 'me/app', 7, 'abc123', 'merge')).toEqual({ ok: true, value: 'queued' })
    expect(queue.calls()).toContain('pr merge 7 -R me/app --match-head-commit abc123')
    const refused = fakeGh([
      ['pulls/7/merge', '!gh: Head branch was modified. Review and try the merge again. (HTTP 409)'],
    ])
    expect(await refused.github.merge(refused.dir, 'me/app', 7, 'abc123', 'merge')).toMatchObject({
      ok: false,
      message: 'gh: Head branch was modified. Review and try the merge again. (HTTP 409)',
    })
  })

  it('reads a pull request’s state', async () => {
    const pr = {
      state: 'OPEN',
      isDraft: false,
      mergeStateStatus: 'BLOCKED',
      reviewDecision: null,
      headRefOid: 'abc',
      headRefName: 'fix',
      baseRefName: 'main',
      title: 'Fix',
      url: 'u',
    }
    const { dir, github } = fakeGh([['pr view 7', JSON.stringify(pr)]])
    expect(await github.view(dir, 'me/app', 7)).toEqual({
      ok: true,
      value: {
        state: 'OPEN',
        draft: false,
        mergeState: 'BLOCKED',
        review: '',
        head: 'abc',
        branch: 'fix',
        base: 'main',
        title: 'Fix',
        url: 'u',
      },
    })
  })

  it('finds what’s below: a GitHub stack’s open layers, or a plain chain’s', async () => {
    const layer = (number: number, head: string, base: string, state = 'open') => ({
      number,
      title: `PR ${number}`,
      html_url: `https://github.com/me/app/pull/${number}`,
      state,
      head: { ref: head, sha: `sha-${number}` },
      base: { ref: base },
    })
    // Listed out of order, with a merged one at the bottom: the walk from the base sorts it out.
    const stacked = fakeGh([
      ['pulls/5 --jq', JSON.stringify({ number: 9, base: { ref: 'main' } })],
      [
        'stacks/9',
        JSON.stringify({
          pull_requests: [
            layer(4, 'b', 'a'),
            layer(3, 'a', 'm', 'open'),
            layer(2, 'm', 'main', 'closed'),
            layer(5, 'c', 'b'),
          ],
        }),
      ],
    ])
    expect(await stacked.github.below(stacked.dir, 'me/app', 5)).toEqual({
      ok: true,
      value: {
        stack: 9,
        base: 'main',
        below: [
          { pr: 3, head: 'sha-3', title: 'PR 3', url: 'https://github.com/me/app/pull/3' },
          { pr: 4, head: 'sha-4', title: 'PR 4', url: 'https://github.com/me/app/pull/4' },
        ],
      },
    })
    const pr = (number: number, head: string, base: string, fork = false) => ({
      number,
      title: `PR ${number}`,
      url: `u${number}`,
      headRefName: head,
      headRefOid: `sha-${number}`,
      baseRefName: base,
      isCrossRepository: fork,
    })
    const chain = fakeGh([
      ['pulls/4 --jq', 'null'],
      ['repo view', 'main'],
      ['--state all', '[]'],
      ['pr list', JSON.stringify([pr(4, 'b', 'a'), pr(3, 'a', 'main'), pr(8, 'a', 'x', true)])],
    ])
    expect(await chain.github.below(chain.dir, 'me/app', 4)).toEqual({
      ok: true,
      value: { stack: null, base: 'main', below: [{ pr: 3, head: 'sha-3', title: 'PR 3', url: 'u3' }] },
    })
    // Into a merged one's branch that wasn't deleted: GitHub never moved it on, so it's refused.
    const dead = fakeGh([
      ['pulls/9 --jq', 'null'],
      ['repo view', 'main'],
      ['--head old', JSON.stringify([{ number: 2, state: 'MERGED' }])],
      ['pr list', JSON.stringify([pr(9, 'new', 'old')])],
    ])
    expect(await dead.github.below(dead.dir, 'me/app', 9)).toMatchObject({
      ok: true,
      value: { refused: '#9 goes into old, the branch of #2, which is merged. Change #9’s base on GitHub first.' },
    })
  })

  it('merges a stack in the background, and reads how it went', async () => {
    const { dir, github, calls } = fakeGh([
      ['merge-async/u1', JSON.stringify({ status: 'failed', details: { message: 'Merge conflict detected' } })],
      ['merge-async/u2', JSON.stringify({ status: 'pending', details: { message: 'Merging' } })],
      ['merge-async/u3', JSON.stringify({ status: 'merged', details: { message: 'Merged', sha: 'm1' } })],
      ['merge-async/u4', JSON.stringify({ status: 'enqueued', details: { message: 'Queued' } })],
      [
        'pulls/4/merge-async',
        JSON.stringify({ status: 'pending', details: { uuid: 'u1', message: '', expected_head_sha: 'abc' } }),
      ],
    ])
    expect(await github.mergeStack(dir, 'me/app', 4, 'abc', 'merge')).toEqual({
      ok: true,
      value: { state: 'running', job: 'u1' },
    })
    expect(calls()).toContain('api -X PUT repos/me/app/pulls/4/merge-async -f sha=abc -f merge_method=merge')
    expect(await github.stackJob(dir, 'me/app', 4, 'u1')).toEqual({
      ok: true,
      value: { state: 'failed', message: 'Merge conflict detected' },
    })
    expect(await github.stackJob(dir, 'me/app', 4, 'u2')).toEqual({ ok: true, value: { state: 'running', job: 'u2' } })
    expect(await github.stackJob(dir, 'me/app', 4, 'u3')).toEqual({ ok: true, value: { state: 'done' } })
    expect(await github.stackJob(dir, 'me/app', 4, 'u4')).toEqual({ ok: true, value: { state: 'queued' } })
  })

  it('tells a commit merged into the base from one squashed', async () => {
    const { dir, github } = fakeGh([
      ['main...in', 'behind'],
      ['main...out', 'diverged'],
    ])
    expect(await github.contains(dir, 'me/app', 'main', 'in')).toEqual({ ok: true, value: true })
    expect(await github.contains(dir, 'me/app', 'main', 'out')).toEqual({ ok: true, value: false })
  })
})

describe('mergeGitHub, group B review', () => {
  const pr = (number: number, head: string, base: string) => ({
    number,
    title: `PR ${number}`,
    url: `u${number}`,
    headRefName: head,
    headRefOid: `sha-${number}`,
    baseRefName: base,
    isCrossRepository: false,
  })

  it('ends a chain at the default branch: a main → release pull request isn’t below', async () => {
    const flow = fakeGh([
      ['pulls/10 --jq', 'null'],
      ['repo view', 'main'],
      ['--state all', '[]'],
      ['pr list', JSON.stringify([pr(10, 'feature', 'main'), pr(5, 'main', 'release')])],
    ])
    expect(await flow.github.below(flow.dir, 'me/app', 10)).toEqual({
      ok: true,
      value: { stack: null, base: 'main', below: [] },
    })
    // Into the default branch, it doesn't ask who else's branch that is.
    expect(flow.calls()).not.toMatch(/--head main/)
  })

  it('reads no rulesets as none on a private repo on a free plan', async () => {
    const { dir, github } = fakeGh([
      [
        'rules/branches/main',
        '!gh: Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)',
      ],
      ['branches/main', JSON.stringify({ required_status_checks: { contexts: ['Check'] } })],
    ])
    expect(await github.required(dir, 'me/app', 'main')).toEqual({ ok: true, value: ['Check'] })
  })

  it('doesn’t read the required checks when branch protection couldn’t be read', async () => {
    const { dir, github, calls } = fakeGh([
      ['rules/branches/main', '[]'],
      ['branches/main', '!gh: Server Error (HTTP 502)'],
    ])
    expect(await github.required(dir, 'me/app', 'main')).toMatchObject({ ok: false })
    // Not kept: asked again next time.
    await github.required(dir, 'me/app', 'main')
    expect(calls().match(/rules\/branches/g)).toHaveLength(2)
  })
})

describe('pushedFrom', () => {
  const git = (cwd: string, ...args: string[]): string =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }).trim()
  const commit = (cwd: string, message: string): string => {
    git(cwd, 'commit', '-q', '--allow-empty', '-m', message)
    return git(cwd, 'rev-parse', 'HEAD')
  }
  /** A remote, the chat's clone on branch `fix`, and someone else's clone. */
  function repos() {
    const root = mkdtempSync(join(tmpdir(), 'pushed-from-'))
    const remote = join(root, 'remote.git')
    git(root, 'init', '-q', '--bare', remote)
    const mine = join(root, 'mine')
    git(root, 'clone', '-q', remote, mine)
    git(mine, 'switch', '-q', '-c', 'fix')
    const a1 = commit(mine, 'a1')
    git(mine, 'push', '-q', '-u', 'origin', 'fix')
    const a2 = commit(mine, 'a2')
    git(mine, 'push', '-q')
    const theirs = join(root, 'theirs')
    git(root, 'clone', '-q', '-b', 'fix', remote, theirs)
    return { mine, theirs, a1, a2 }
  }

  it('is the folder’s own last push; an older commit is GitHub catching up', async () => {
    const { mine, a1, a2 } = repos()
    expect(await pushedFrom(mine, 'fix', a2)).toBe('pushed')
    // Pushed a1 then a2, and GitHub still shows a1: the watcher waits a little for it.
    expect(await pushedFrom(mine, 'fix', a1)).toBe('ahead')
    // No remote tracks it here: it can't tell.
    expect(await pushedFrom(mine, 'other', a2)).toBe('unseen')
  })

  it('isn’t someone else’s push that the folder pulled, nor a force-push back it fetched', async () => {
    const { mine, theirs, a1 } = repos()
    const c = commit(theirs, 'c')
    git(theirs, 'push', '-q')
    git(mine, 'pull', '-q', '--ff-only')
    expect(git(mine, 'rev-parse', 'HEAD')).toBe(c)
    expect(await pushedFrom(mine, 'fix', c)).toBe('not')
    git(theirs, 'push', '-q', '--force', 'origin', `${a1}:fix`)
    git(mine, 'fetch', '-q')
    expect(await pushedFrom(mine, 'fix', a1)).toBe('not')
  })

  it('isn’t a push from another worktree of the same repo, which shares the remote branch’s reflog', async () => {
    const { mine } = repos()
    // The folder on main, and an agent's worktree of it on fix pushing a commit made there.
    git(mine, 'switch', '-q', '-c', 'main')
    const tree = join(mine, '..', 'tree')
    git(mine, 'worktree', 'add', '-q', tree, 'fix')
    const b = commit(tree, 'b')
    git(tree, 'push', '-q')
    expect(await pushedFrom(tree, 'fix', b)).toBe('pushed')
    // The folder saw an "update by push", but not one of its own.
    expect(await pushedFrom(mine, 'fix', b)).toBe('not')
  })

  it('gives the last push for Carry on when done, unless a fetch came since', async () => {
    const { mine, theirs, a2 } = repos()
    expect(await lastPush(mine, 'fix')).toBe(a2)
    expect(await lastPush(mine, 'other')).toBeNull()
    commit(theirs, 'c')
    git(theirs, 'push', '-q')
    git(mine, 'fetch', '-q')
    expect(await lastPush(mine, 'fix')).toBeNull()
  })

  it('can’t tell in a single-branch clone, whose pushes aren’t tracked', async () => {
    const { mine } = repos()
    const root = join(mine, '..')
    const single = join(root, 'single')
    git(root, 'clone', '-q', '--single-branch', '-b', 'fix', join(root, 'remote.git'), single)
    git(single, 'switch', '-q', '-c', 'other')
    const d = commit(single, 'd')
    git(single, 'push', '-q', '-u', 'origin', 'other')
    expect(await pushedFrom(single, 'other', d)).toBe('unseen')
  })
})
