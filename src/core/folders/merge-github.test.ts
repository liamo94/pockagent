import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { mergeGitHub } from './merge-github'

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
