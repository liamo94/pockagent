import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { githubPlace } from './github'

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
