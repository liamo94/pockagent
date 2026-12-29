import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { branchPullRequests, ghProblem, githubPlace } from './github'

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

  it('doesn’t call a folder that’s gone "no gh": both fail with ENOENT', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gh-gone-'))
    const gone = await branchPullRequests(join(dir, 'gone'), process.execPath, 'x')
    expect(gone).toMatchObject({ ok: false, problem: 'failed' })
    const noGh = await branchPullRequests(dir, join(dir, 'no-gh'), 'x')
    expect(noGh).toMatchObject({ ok: false, problem: 'no-gh' })
  })
})
