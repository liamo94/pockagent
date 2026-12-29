import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { settled } from './settled'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const BRANCH = 'pockagent/abcdef12'

/**
 * A repo pushed to a bare `origin`, with a chat's worktree on `pockagent/abcdef12` made from main,
 * ready a minute ago. `.env` is ignored and copied in by "setup".
 */
function place() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'settled-')))
  made.push(dir)
  const origin = join(dir, 'origin.git')
  const repo = join(dir, 'repo')
  const top = join(dir, 'tree')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin])
  mkdirSync(repo)
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd, stdio: 'pipe' })
      .toString()
      .trim()
  git(repo, 'init', '-q', '-b', 'main')
  writeFileSync(join(repo, '.gitignore'), '.env\nnode_modules/\n')
  writeFileSync(join(repo, 'a.txt'), 'one\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-qm', 'First')
  git(repo, 'remote', 'add', 'origin', origin)
  git(repo, 'push', '-q', '-u', 'origin', 'main')
  git(repo, 'remote', 'set-head', 'origin', 'main')
  git(repo, 'worktree', 'add', '-q', '-b', BRANCH, top, 'HEAD')
  writeFileSync(join(top, '.env'), 'TOKEN=1\n')
  const readyAt = Date.now() + 1_000
  const old = new Date(Date.now() - 60_000)
  utimesSync(join(top, '.env'), old, old)
  const later = (path: string) => utimesSync(path, new Date(readyAt + 5_000), new Date(readyAt + 5_000))
  const commit = (message: string) => {
    writeFileSync(join(top, 'a.txt'), `${message}\n`)
    git(top, 'commit', '-qam', message)
    return git(top, 'rev-parse', 'HEAD')
  }
  return { repo, top, origin, git, commit, later, tree: { top, repo, branch: BRANCH, readyAt } }
}

describe('what’s safe to remove', () => {
  it('lets a worktree that was never used go, branch and all', async () => {
    const { tree } = place()
    expect(await settled(tree)).toEqual({
      merged: 'in-base',
      pushed: true,
      kept: [],
      removable: true,
      branchDeletable: true,
      github: null,
      gone: false,
      at: { head: expect.any(String), branch: expect.any(String) },
    })
  })

  it('says its branch can’t go when the branch is already gone', async () => {
    const { git, top, tree } = place()
    // An agent moved off the chat's branch, then it was deleted outside pockagent.
    git(top, 'switch', '-q', '--detach')
    git(top, 'branch', '-D', tree.branch)
    expect(await settled(tree)).toMatchObject({ removable: true, merged: 'in-base', branchDeletable: false })
  })

  it('keeps one with changes not committed, or commits nowhere else', async () => {
    const { tree, top, commit } = place()
    writeFileSync(join(top, 'new.txt'), 'x')
    expect((await settled(tree)).kept).toEqual([{ kind: 'changes', files: 1 }])
    rmSync(join(top, 'new.txt'))
    commit('Two')
    expect(await settled(tree)).toMatchObject({
      merged: null,
      pushed: false,
      kept: [{ kind: 'commits', commits: 1 }],
      removable: false,
    })
  })

  it('lets a pushed one go but keeps its branch until it merges', async () => {
    const { tree, top, commit, git } = place()
    commit('Two')
    git(top, 'push', '-q', 'origin', BRANCH)
    expect(await settled(tree)).toMatchObject({
      merged: null,
      pushed: true,
      kept: [],
      removable: true,
      branchDeletable: false,
    })
  })

  it('counts a squash merge by its pull request’s tip, even with the branch deleted on GitHub', async () => {
    const { tree, commit } = place()
    const tip = commit('Two')
    const merged = { ok: true as const, value: [{ number: 518, state: 'MERGED' as const, head: tip, url: 'https://github.com/me/app/pull/518' }] }
    expect(await settled(tree, merged)).toMatchObject({
      merged: { pr: 518 },
      pushed: true,
      kept: [],
      branchDeletable: true,
    })
  })

  it('doesn’t count a merge when a commit came after it', async () => {
    const { tree, commit } = place()
    const tip = commit('Two')
    commit('Three')
    const merged = { ok: true as const, value: [{ number: 518, state: 'MERGED' as const, head: tip, url: 'https://github.com/me/app/pull/518' }] }
    expect(await settled(tree, merged)).toMatchObject({ merged: null, kept: [{ kind: 'commits', commits: 2 }] })
  })

  it('counts a merge into the default branch with no pull request', async () => {
    const { tree, repo, top, commit, git } = place()
    commit('Two')
    git(top, 'push', '-q', 'origin', `${BRANCH}:main`)
    git(repo, 'fetch', '-q', 'origin')
    expect(await settled(tree)).toMatchObject({ merged: 'in-base', branchDeletable: true })
  })

  it('says why GitHub didn’t answer, and judges by git alone', async () => {
    const { tree, commit } = place()
    commit('Two')
    const signedOut = { ok: false as const, problem: 'signed-out' as const, message: 'gh auth login' }
    expect(await settled(tree, signedOut)).toMatchObject({ github: 'signed-out', merged: null, removable: false })
  })

  it('keeps one with a stash made there', async () => {
    const { tree, top, git } = place()
    writeFileSync(join(top, 'a.txt'), 'changed\n')
    git(top, 'stash', '-q')
    expect((await settled(tree)).kept).toEqual([{ kind: 'stash', stashes: 1 }])
  })

  it('keeps one with a rebase stopped part-way', async () => {
    const { tree, repo, top, commit, git } = place()
    commit('Mine')
    writeFileSync(join(repo, 'a.txt'), 'theirs\n')
    git(repo, 'commit', '-qam', 'Theirs')
    expect(() => git(top, 'rebase', 'main')).toThrow()
    const kept = (await settled(tree)).kept
    expect(kept).toContainEqual({ kind: 'stopped', what: 'rebase' })
  })

  it('keeps one with an ignored file changed in it, but not for node_modules', async () => {
    const { tree, top, later } = place()
    mkdirSync(join(top, 'node_modules', 'x'), { recursive: true })
    writeFileSync(join(top, 'node_modules', 'x', 'index.js'), '')
    expect((await settled(tree)).kept).toEqual([])
    writeFileSync(join(top, '.env'), 'TOKEN=2\n')
    later(join(top, '.env'))
    expect((await settled(tree)).kept).toEqual([{ kind: 'ignored', paths: ['.env'] }])
  })

  it('sees new files even when git is set not to show them', async () => {
    const { tree, top, git } = place()
    git(top, 'config', 'status.showUntrackedFiles', 'no')
    writeFileSync(join(top, 'new.txt'), 'x')
    expect((await settled(tree)).kept).toEqual([{ kind: 'changes', files: 1 }])
  })

  it('finds ignored files changed inside folders, ignored or not, and in a folder git ignores whole', async () => {
    const { tree, repo, top, later } = place()
    writeFileSync(join(repo, '.git', 'info', 'exclude'), '*.local\nsecrets/\n')
    mkdirSync(join(top, 'config'))
    writeFileSync(join(top, 'config', 'db.local'), 'x')
    later(join(top, 'config', 'db.local'))
    mkdirSync(join(top, 'secrets'))
    writeFileSync(join(top, 'secrets', 'key'), 'x')
    later(join(top, 'secrets', 'key'))
    const kept = (await settled(tree)).kept
    expect(kept).toEqual([{ kind: 'ignored', paths: expect.arrayContaining(['config/db.local', 'secrets']) }])
  })

  it('lets a squash-merged one with a commit pushed after the merge go, but keeps its branch', async () => {
    const { tree, top, commit, git } = place()
    const tip = commit('Two')
    commit('After the merge')
    git(top, 'push', '-q', 'origin', BRANCH)
    const merged = { ok: true as const, value: [{ number: 518, state: 'MERGED' as const, head: tip, url: 'https://github.com/me/app/pull/518' }] }
    expect(await settled(tree, merged)).toMatchObject({ merged: null, pushed: true, kept: [], removable: true, branchDeletable: false })
  })

  it('keeps one whose agent switched to a branch of its own with commits only on it', async () => {
    const { tree, top, git, commit } = place()
    git(top, 'switch', '-qc', 'side')
    commit('On side, pushed nowhere')
    // The chat's branch never moved and is in main, but side's commit is on no remote: the worktree
    // going would leave a branch nobody sees with work only there.
    expect(await settled(tree)).toMatchObject({ kept: [{ kind: 'commits', commits: 1 }], removable: false })
    git(top, 'push', '-q', 'origin', 'side')
    expect(await settled(tree)).toMatchObject({ kept: [], removable: true, branchDeletable: false })
  })

  it('keeps one with a stash made on the branch its agent switched to', async () => {
    const { tree, top, git } = place()
    git(top, 'switch', '-qc', 'side')
    writeFileSync(join(top, 'a.txt'), 'changed\n')
    git(top, 'stash', '-q')
    expect((await settled(tree)).kept).toEqual([{ kind: 'stash', stashes: 1 }])
  })

  it('lets a worktree deleted by hand go, so it can be pruned', async () => {
    const { tree, top } = place()
    rmSync(top, { recursive: true, force: true })
    expect(await settled(tree)).toMatchObject({ gone: true, removable: true, merged: 'in-base' })
  })
})
