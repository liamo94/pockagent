import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { GhAnswer } from '@shared/settled'
import { branchDetails, deleteBranch, deleteRemoteBranch } from './branch-list'
import {
  ASK_AGAIN_MS,
  askGitHubForDefaultBranches,
  githubDefaultBranch,
  KEEP_MS,
  knownDefaultBranch,
  type DefaultBranchAsker,
} from './default-branch'
import { githubPlace, repoDefaultBranch } from './github'
import { defaultRef, defaultRefs, settled } from './settled'

const made: string[] = []
afterEach(() => {
  askGitHubForDefaultBranches(null)
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const temp = () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'default-branch-')))
  made.push(dir)
  return dir
}

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd, stdio: 'pipe' })
    .toString()
    .trim()

/**
 * A repo made with `git init` and `git remote add`, so no `origin/HEAD`, whose remote has `main`
 * and `develop`, the default on GitHub.
 */
function localRepo(): string {
  const root = temp()
  git(root, 'init', '-q', '-b', 'develop')
  writeFileSync(join(root, 'a.txt'), 'a')
  git(root, 'add', '.')
  git(root, 'commit', '-qm', 'one')
  git(root, 'remote', 'add', 'origin', 'git@github.com:me/app.git')
  git(root, 'update-ref', 'refs/remotes/origin/develop', 'HEAD')
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
  return root
}

/** An asker that says `name` (or no answer), counting what it was asked. */
function asker(said: GhAnswer<string> | null) {
  const asked: string[] = []
  const ask: DefaultBranchAsker = async (_folder, repo) => {
    asked.push(repo)
    return said
  }
  return { asked, ask }
}

describe('the default branch from GitHub', () => {
  it('takes GitHub’s default over a guess of main, asked once per repo', async () => {
    const root = localRepo()
    // Without GitHub, git alone guesses main.
    expect(await defaultRef(root)).toBe('refs/remotes/origin/main')
    const { asked, ask } = asker({ ok: true, value: 'develop' })
    askGitHubForDefaultBranches(ask)
    expect(await Promise.all([defaultRef(root), defaultRef(root)])).toEqual([
      'refs/remotes/origin/develop',
      'refs/remotes/origin/develop',
    ])
    expect(await defaultRef(root)).toBe('refs/remotes/origin/develop')
    expect(asked).toEqual(['me/app'])
    // The ⌘K place says it too, without asking.
    expect(knownDefaultBranch('Me/App')).toBe('develop')
    expect((await githubPlace(root))?.base).toBe('develop')
    expect(asked).toEqual(['me/app'])
  })

  it('takes GitHub’s answer over a stale origin/HEAD, but not a branch that isn’t fetched', async () => {
    const root = localRepo()
    git(root, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main')
    askGitHubForDefaultBranches(asker({ ok: true, value: 'develop' }).ask)
    expect(await defaultRef(root)).toBe('refs/remotes/origin/develop')
    askGitHubForDefaultBranches(asker({ ok: true, value: 'trunk' }).ask)
    expect(await defaultRef(root)).toBe('refs/remotes/origin/main')
  })

  it('falls back quietly without gh, offline or off GitHub, and asks again after a while', async () => {
    const root = localRepo()
    const none = asker(null)
    askGitHubForDefaultBranches(none.ask)
    expect(await defaultRef(root)).toBe('refs/remotes/origin/main')
    const offline = asker({ ok: false, problem: 'offline', message: '' })
    askGitHubForDefaultBranches(offline.ask)
    expect(await defaultRef(root)).toBe('refs/remotes/origin/main')
    expect(await defaultRef(root)).toBe('refs/remotes/origin/main')
    expect(offline.asked).toEqual(['me/app'])
    expect(await githubDefaultBranch(root, 'me/app', Date.now() + ASK_AGAIN_MS + 1)).toBeNull()
    expect(offline.asked).toEqual(['me/app', 'me/app'])
    // A remote that isn't GitHub isn't asked about.
    git(root, 'remote', 'set-url', 'origin', 'git@gitlab.com:me/app.git')
    expect(await defaultRef(root)).toBe('refs/remotes/origin/main')
    expect(offline.asked).toHaveLength(2)
  })

  it('keeps an answer an hour, then asks again, keeping the name when GitHub can’t say', async () => {
    const root = localRepo()
    let said: GhAnswer<string> = { ok: true, value: 'develop' }
    const asked: number[] = []
    askGitHubForDefaultBranches(async () => (asked.push(1), said))
    const now = Date.now()
    expect(await githubDefaultBranch(root, 'me/app', now)).toBe('develop')
    expect(await githubDefaultBranch(root, 'me/app', now + KEEP_MS - 1)).toBe('develop')
    expect(asked).toHaveLength(1)
    // Renamed on GitHub: seen once the hour is up.
    said = { ok: true, value: 'trunk' }
    expect(await githubDefaultBranch(root, 'me/app', now + KEEP_MS + 1)).toBe('trunk')
    expect(asked).toHaveLength(2)
    // Offline the hour after: the name it had stands, for another hour.
    said = { ok: false, problem: 'offline', message: '' }
    expect(await githubDefaultBranch(root, 'me/app', now + 2 * KEEP_MS + 2)).toBe('trunk')
    expect(knownDefaultBranch('me/app')).toBe('trunk')
    expect(await githubDefaultBranch(root, 'me/app', now + 2 * KEEP_MS + 3)).toBe('trunk')
    expect(asked).toHaveLength(3)
  })

  it('reads gh repo view’s answer', async () => {
    const dir = temp()
    const gh = join(dir, 'gh')
    const answer = join(dir, 'answer.json')
    writeFileSync(gh, `#!/bin/sh\necho "$*" >> '${dir}/calls'\ncat '${answer}'\n`, { mode: 0o755 })
    writeFileSync(answer, JSON.stringify({ defaultBranchRef: { name: 'develop' } }))
    expect(await repoDefaultBranch(dir, gh, 'me/app')).toEqual({ ok: true, value: 'develop' })
    expect(readFileSync(join(dir, 'calls'), 'utf8').trim()).toBe('repo view me/app --json defaultBranchRef')
    writeFileSync(answer, JSON.stringify({ defaultBranchRef: null }))
    expect(await repoDefaultBranch(dir, gh, 'me/app')).toEqual({ ok: true, value: '' })
    writeFileSync(answer, 'not json')
    expect(await repoDefaultBranch(dir, gh, 'me/app')).toMatchObject({ ok: false, problem: 'failed' })
  })
})

describe('a repo whose default is develop, with a main too', () => {
  /** `localRepo` with `main` one commit behind `develop`, so merged into it, local and on origin. */
  function withMain(): string {
    const root = localRepo()
    git(root, 'branch', 'main')
    writeFileSync(join(root, 'b.txt'), 'b')
    git(root, 'add', '.')
    git(root, 'commit', '-qm', 'two')
    git(root, 'update-ref', 'refs/remotes/origin/develop', 'HEAD')
    git(root, 'update-ref', 'refs/remotes/origin/main', 'main')
    git(root, 'branch', 'done', 'main')
    askGitHubForDefaultBranches(asker({ ok: true, value: 'develop' }).ask)
    return root
  }

  it('judges merged against develop but keeps main as a default branch', async () => {
    const root = withMain()
    expect(await defaultRefs(root)).toEqual({
      base: 'refs/remotes/origin/develop',
      trunks: new Set(['develop', 'main']),
    })
    const deps = { ownDir: join(root, 'no-worktrees'), home: root }
    const by = Object.fromEntries((await branchDetails(root, deps))!.details.map((d) => [d.name, d]))
    expect(by.develop).toMatchObject({ trunk: true })
    expect(by.main).toMatchObject({ trunk: true, merged: 'in-base', onRemote: 'origin/main' })
    // A branch merged into develop the same way is anyone's to delete.
    expect(by.done).toMatchObject({ trunk: false, merged: 'in-base' })
    await expect(deleteBranch(root, 'main', by.main!.tip, deps)).rejects.toThrow('default branch')
    await expect(deleteRemoteBranch(root, 'main', deps)).rejects.toThrow('default branch')
    await deleteBranch(root, 'done', by.done!.tip, deps)
  })

  it('never lets Clean up delete main from a worktree it’s checked out in', async () => {
    const root = withMain()
    const top = join(temp(), 'wt')
    git(root, 'worktree', 'add', '-q', top, 'main')
    const main = await settled({ top, branch: 'main', repo: root, readyAt: Date.now() + 60_000 })
    expect(main).toMatchObject({ merged: 'in-base', removable: true, branchDeletable: false })
    git(root, 'worktree', 'remove', top)
    git(root, 'worktree', 'add', '-q', top, 'done')
    const done = await settled({ top, branch: 'done', repo: root, readyAt: Date.now() + 60_000 })
    expect(done).toMatchObject({ merged: 'in-base', removable: true, branchDeletable: true })
  })
})
