import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  branchPullRequestAnswer,
  branchPullRequests,
  ghProblem,
  githubPlace,
  pullRequestChecks,
  REPO_PR_LIMIT,
  repoPullRequests,
} from './github'

/** A repo with one commit on `branch` and `remotes`, nothing fetched. */
function repo(branch: string, remotes: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'gh-place-'))
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' }).toString().trim()
  git('init', '-q', '-b', branch)
  mkdirSync(join(root, 'apps/web'), { recursive: true })
  writeFileSync(join(root, 'apps/web/a.txt'), 'a')
  git('add', '.')
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one')
  for (const [name, url] of Object.entries(remotes)) git('remote', 'add', name, url)
  return root
}
const ref = (root: string, name: string) =>
  execFileSync('git', ['update-ref', name, 'HEAD'], { cwd: root, stdio: 'pipe' })

describe('githubPlace', () => {
  it('reads the repo, the folder in it, and that nothing is known before a fetch', async () => {
    const root = repo('master', { origin: 'git@github.com:me/app.git' })
    expect(await githubPlace(join(root, 'apps/web'))).toEqual({
      name: 'me/app',
      url: 'https://github.com/me/app',
      branch: 'master',
      base: null,
      pushed: false,
      upstream: null,
      path: 'apps/web',
    })
  })

  it('takes master as the base when that’s what the remote has, and sees a pushed branch', async () => {
    const root = repo('fix', { origin: 'https://github.com/me/app' })
    ref(root, 'refs/remotes/origin/master')
    ref(root, 'refs/remotes/origin/fix')
    expect(await githubPlace(root)).toMatchObject({ branch: 'fix', base: 'master', pushed: true, path: '' })
  })

  it('finds the repo a fork came from', async () => {
    const root = repo('fix', { origin: 'git@github.com:me/app.git', upstream: 'https://github.com/org/app.git' })
    expect((await githubPlace(root))?.upstream).toEqual({ name: 'org/app', url: 'https://github.com/org/app' })
  })

  it('is null off GitHub or outside git', async () => {
    expect(await githubPlace(repo('main', { origin: 'git@gitlab.com:me/app.git' }))).toBeNull()
    expect(await githubPlace(mkdtempSync(join(tmpdir(), 'no-git-')))).toBeNull()
  })
})

describe('ghProblem', () => {
  it('tells none, signed out, slow, offline and no gh apart', () => {
    expect(ghProblem({ code: 1, stderr: 'no pull requests found for branch "x"' })).toBeNull()
    expect(ghProblem({ code: 4, stderr: 'To get started with GitHub CLI, please run:  gh auth login' })).toBe(
      'signed-out',
    )
    expect(ghProblem({ killed: true, code: null as never })).toBe('slow')
    expect(ghProblem({ code: 1, stderr: 'error connecting to api.github.com' })).toBe('offline')
    expect(ghProblem({ code: 'ENOENT' })).toBe('no-gh')
    expect(ghProblem({ code: 1, stderr: 'GraphQL: Something went wrong' })).toBe('failed')
  })

  it('tells a repo that isn’t on GitHub from signed out, though gh says "gh auth login" for both', () => {
    // As gh 2.97 says it in a repo whose remote is on GitLab (end review of Phase 15).
    const gitlab =
      'none of the git remotes configured for this repository point to a known GitHub host. To tell gh about a new GitHub host, please use `gh auth login`'
    expect(ghProblem({ code: 1, stderr: gitlab })).toBe('not-github')
    expect(ghProblem({ code: 1, stderr: 'no git remotes found' })).toBe('not-github')
  })

  it('doesn’t call a folder that’s gone "no gh": both fail with ENOENT', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gh-gone-'))
    const gone = await branchPullRequests(join(dir, 'gone'), process.execPath, 'x')
    expect(gone).toMatchObject({ ok: false, problem: 'failed' })
    const noGh = await branchPullRequests(dir, join(dir, 'no-gh'), 'x')
    expect(noGh).toMatchObject({ ok: false, problem: 'no-gh' })
  })
})

describe('branchPullRequestAnswer', () => {
  it('says an open pull request conflicts with its base when GitHub says DIRTY (Review 3)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gh-dirty-'))
    const view = (state: string) => ({
      number: 7,
      title: 'T',
      url: 'u',
      state,
      isDraft: false,
      baseRefName: 'main',
      headRefName: 'feat',
      isCrossRepository: false,
      mergeStateStatus: 'DIRTY',
    })
    const fake = (state: string) => {
      writeFileSync(join(dir, 'view.json'), JSON.stringify(view(state)))
      const gh = join(dir, 'gh')
      writeFileSync(gh, `#!/bin/sh\ncase "$*" in "pr view"*) cat '${dir}/view.json';; *) echo '[]';; esac\n`, {
        mode: 0o755,
      })
      return gh
    }
    const open = await branchPullRequestAnswer(dir, fake('OPEN'))
    expect(open.ok && open.value?.pr.conflicts).toBe(true)
    const merged = await branchPullRequestAnswer(dir, fake('MERGED'))
    expect(merged.ok && merged.value?.pr.conflicts).toBeUndefined()
  })
})

describe('repoPullRequests', () => {
  it('says the list was cut short when it was full, though pull requests from forks are left out', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gh-repo-prs-'))
    const many = (n: number, forks: number) =>
      Array.from({ length: n }, (_, i) => ({
        number: i + 1,
        state: 'MERGED',
        headRefName: `b${i}`,
        baseRefName: 'main',
        headRefOid: 'x',
        isCrossRepository: i < forks,
        url: `u${i}`,
      }))
    const fake = (list: unknown[]) => {
      const answer = join(dir, 'answer.json')
      writeFileSync(answer, JSON.stringify(list))
      const gh = join(dir, 'gh')
      writeFileSync(gh, `#!/bin/sh\ncat '${answer}'\n`, { mode: 0o755 })
      return gh
    }
    const full = await repoPullRequests(dir, fake(many(REPO_PR_LIMIT, 1)))
    expect(full).toMatchObject({ ok: true, value: { cut: true } })
    expect(full.ok && full.value.prs).toHaveLength(REPO_PR_LIMIT - 1)
    const short = await repoPullRequests(dir, fake(many(12, 1)))
    expect(short).toMatchObject({ ok: true, value: { cut: false } })
  })
})

/** A fake `gh` that prints `all` for `pr checks`, and `required` when `--required` is there too. */
function fakeChecks(all: string, required: string, { fail = '' } = {}): { dir: string; gh: string } {
  const dir = mkdtempSync(join(tmpdir(), 'gh-checks-'))
  writeFileSync(join(dir, 'all.json'), all)
  writeFileSync(join(dir, 'required.json'), required)
  const gh = join(dir, 'gh')
  const body = fail
    ? `echo '${fail}' >&2; exit 1`
    : `case "$*" in *--required*) cat '${dir}/required.json';; *) cat '${dir}/all.json';; esac`
  writeFileSync(gh, `#!/bin/sh\necho "$*" >> '${dir}/calls'\n${body}\n`, { mode: 0o755 })
  return { dir, gh }
}

describe('pullRequestChecks', () => {
  it('marks the required ones, by name, and keeps GitHub’s buckets', async () => {
    const all = [
      { name: 'Checks (Linux)', workflow: 'CI', bucket: 'pass', link: 'l1' },
      { name: 'Tests (macOS)', workflow: 'CI', bucket: 'cancel', link: 'l2' },
      { name: 'Changelog', workflow: 'Changelog', bucket: 'pending', link: 'l3' },
      { name: 'New', bucket: 'something-new' },
    ]
    const { dir, gh } = fakeChecks(
      JSON.stringify(all),
      JSON.stringify([{ name: 'Checks (Linux)' }, { name: 'Changelog' }]),
    )
    const answer = await pullRequestChecks(dir, gh, 12)
    expect(answer).toEqual({
      ok: true,
      value: [
        { name: 'Checks (Linux)', workflow: 'CI', bucket: 'pass', required: true, link: 'l1' },
        { name: 'Tests (macOS)', workflow: 'CI', bucket: 'cancel', required: false, link: 'l2' },
        { name: 'Changelog', workflow: 'Changelog', bucket: 'pending', required: true, link: 'l3' },
        // A bucket gh adds later waits, rather than passing.
        { name: 'New', workflow: '', bucket: 'pending', required: false, link: '' },
      ],
    })
    expect(readFileSync(join(dir, 'calls'), 'utf8')).toContain('pr checks 12 --required --json name')
  })

  it('has none when GitHub reports none, and says why when gh can’t answer', async () => {
    const none = fakeChecks('', '', { fail: "no checks reported on the 'fix' branch" })
    expect(await pullRequestChecks(none.dir, none.gh)).toEqual({ ok: true, value: [] })
    const out = fakeChecks('', '', { fail: 'error connecting to api.github.com' })
    expect(await pullRequestChecks(out.dir, out.gh)).toMatchObject({ ok: false, problem: 'offline' })
  })
})
