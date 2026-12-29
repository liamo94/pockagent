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
    expect(queue.calls()).toContain('pr merge 7 --match-head-commit abc123')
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
    expect(await github.view(dir, 7)).toEqual({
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
})
