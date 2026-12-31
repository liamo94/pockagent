import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { branchState, deleteVerdict, remoteDeletable } from '@shared/branch-list'
import {
  branchDetails,
  commitsOnlyOn,
  deleteBranch,
  deleteRemoteBranch,
  makerOfBranch,
  worktreeCount,
  type BranchDeps,
} from './branch-list'
import { REPO_PR_LIMIT, type RepoPullRequest } from './github'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd, stdio: 'pipe' })
    .toString()
    .trim()

const commit = (cwd: string, file: string, message: string) => {
  writeFileSync(join(cwd, file), `${message}\n`)
  git(cwd, 'add', '.')
  git(cwd, 'commit', '-qm', message)
  return git(cwd, 'rev-parse', 'HEAD')
}

/**
 * A clone of a bare origin with: `done`, merged into main by its commits; `t3/squash`, pushed and
 * squash-merged as #5; `mine`, a commit only here; `pushed`, a commit on origin too, with #7 open
 * into it; `origin/theirs`, only on the remote; and `pockagent/abc` checked out in a worktree.
 */
function place() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'branch-list-')))
  made.push(dir)
  const origin = join(dir, 'origin.git')
  const repo = join(dir, 'repo')
  git(dir, 'init', '-q', '--bare', '-b', 'main', origin)
  git(dir, 'clone', '-q', origin, repo)
  commit(repo, 'a.txt', 'First')
  git(repo, 'push', '-q', 'origin', 'main')

  git(repo, 'switch', '-qc', 'done')
  commit(repo, 'done.txt', 'Done')
  git(repo, 'switch', '-q', 'main')
  git(repo, 'merge', '-q', '--ff-only', 'done')

  git(repo, 'switch', '-qc', 't3/squash')
  const squashTip = commit(repo, 'squash.txt', 'Squash me')
  git(repo, 'push', '-q', 'origin', 't3/squash')
  git(repo, 'switch', '-q', 'main')
  git(repo, 'merge', '-q', '--squash', 't3/squash')
  git(repo, 'commit', '-qm', 'Squash me (#5)')

  git(repo, 'switch', '-qc', 'mine')
  commit(repo, 'mine.txt', 'Mine')
  git(repo, 'switch', '-q', 'main')

  git(repo, 'switch', '-qc', 'pushed')
  commit(repo, 'pushed.txt', 'Pushed')
  git(repo, 'push', '-q', 'origin', 'pushed')
  git(repo, 'switch', '-q', 'main')

  git(repo, 'switch', '-qc', 'theirs')
  commit(repo, 'theirs.txt', 'Theirs')
  git(repo, 'push', '-q', 'origin', 'theirs')
  git(repo, 'switch', '-q', 'main')
  git(repo, 'branch', '-qD', 'theirs')

  git(repo, 'push', '-q', 'origin', 'main')
  git(repo, 'fetch', '-q', 'origin')
  git(repo, 'remote', 'set-head', 'origin', 'main')
  const own = join(dir, 'data', 'worktrees')
  git(repo, 'worktree', 'add', '-q', '-b', 'pockagent/abc', join(own, 'repo-abc'))

  const prs: RepoPullRequest[] = [
    { number: 7, state: 'OPEN', head: 'x', url: 'u7', branch: 'stacked', base: 'pushed' },
    { number: 6, state: 'OPEN', head: 'y', url: 'u6', branch: 'pushed', base: 'main' },
    { number: 5, state: 'MERGED', head: squashTip, url: 'u5', branch: 't3/squash', base: 'main' },
  ]
  const deps: BranchDeps = {
    ownDir: own,
    home: dir,
    pullRequests: async () => ({ ok: true, value: { prs, cut: false } }),
    openPullRequests: async (_repo, branch) => ({
      ok: true,
      value: prs.filter((p) => p.state === 'OPEN' && (p.base === branch || p.branch === branch)).map((p) => p.number),
    }),
  }
  return { dir, origin, repo, own, deps, squashTip }
}

describe('branchDetails', () => {
  it('says who made each, how far, its pull request, merged and what deleting it loses', async () => {
    const { repo, deps } = place()
    const list = (await branchDetails(repo, deps))!
    const by = Object.fromEntries(list.details.map((d) => [d.name, d]))
    expect(Object.keys(by).sort()).toEqual([
      'done',
      'main',
      'mine',
      'origin/theirs',
      'pockagent/abc',
      'pushed',
      't3/squash',
    ])
    expect(by.main).toMatchObject({ trunk: true, merged: 'in-base', onRemote: 'origin/main' })
    expect(by.done).toMatchObject({ merged: 'in-base', only: 0, onRemote: null, ahead: 0 })
    expect(by['t3/squash']).toMatchObject({
      maker: 't3',
      merged: { pr: 5 },
      only: 0,
      ahead: 1,
      onRemote: 'origin/t3/squash',
    })
    expect(by.mine).toMatchObject({ merged: null, only: 1, ahead: 1, behind: 0, onRemote: null })
    expect(by.mine!.commit.subject).toBe('Mine')
    expect(by.pushed).toMatchObject({ only: 0, pr: { number: 6, state: 'OPEN' }, under: [7] })
    expect(by['origin/theirs']).toMatchObject({ remote: true, onRemote: 'origin/theirs', merged: null })
    expect(by['pockagent/abc']).toMatchObject({ maker: 'pockagent', merged: 'in-base' })
    expect(by['pockagent/abc']!.worktree).toContain('repo-abc')
    expect(list.github).toBeNull()
  })

  it('says you made a branch you named in pockagent’s worktree, with Switch branch… or New branch', async () => {
    const { repo, own, deps } = place()
    // A chat's worktree, switched from its own branch to one you named (Review 3 of Phase 15).
    git(repo, 'worktree', 'add', '-q', '-b', 'feature-x', join(own, 'repo-def'))
    git(repo, 'worktree', 'add', '-q', '-b', 't3/elsewhere', join(own, 'repo-ghi'))
    const by = Object.fromEntries((await branchDetails(repo, deps))!.details.map((d) => [d.name, d]))
    expect(by['feature-x']).toMatchObject({ maker: 'other' })
    expect(by['feature-x']!.worktree).toContain('repo-def')
    // Its name's prefix still says who, and pockagent's own branch is still pockagent's.
    expect(by['t3/elsewhere']).toMatchObject({ maker: 't3' })
    expect(by['pockagent/abc']).toMatchObject({ maker: 'pockagent' })
    // Nowhere checked out, a name with no prefix says nothing, rather than guess you.
    expect(by.mine!.maker).toBeNull()
  })

  it('words each branch and what Delete would do', async () => {
    const { repo, deps } = place()
    const by = Object.fromEntries((await branchDetails(repo, deps))!.details.map((d) => [d.name, d]))
    const home = (p: string) => p
    expect(branchState(by['t3/squash']!)).toBe('merged #5')
    expect(branchState(by.mine!)).toBe('1 commit only here')
    expect(branchState(by.pushed!)).toBe('#6 open')
    expect(branchState(by.main!)).toBe('default branch')
    expect(deleteVerdict(by.mine!, false, home)).toEqual({ kind: 'loses', commits: 1 })
    expect(deleteVerdict(by.pushed!, false, home)).toEqual({ kind: 'safe', why: 'every commit is on origin/pushed' })
    expect(deleteVerdict(by.main!, false, home).kind).toBe('no')
    expect(deleteVerdict(by['pockagent/abc']!, false, home).kind).toBe('no')
    expect(deleteVerdict(by.done!, true, home).kind).toBe('no')
    expect(remoteDeletable(by['t3/squash']!)).toBe(true)
    // Not merged; and GitHub would close #7, which goes into it.
    expect(remoteDeletable(by.pushed!)).toBe(false)
    expect(remoteDeletable(by.main!)).toBe(false)
  })

  it('judges merged by git alone without gh, and says why', async () => {
    const { repo, deps } = place()
    const list = (await branchDetails(repo, {
      ...deps,
      pullRequests: async () => ({ ok: false, problem: 'signed-out', message: '' }),
    }))!
    const squash = list.details.find((d) => d.name === 't3/squash')!
    expect(squash.merged).toBeNull()
    expect(list.github).toBe('signed-out')
  })

  it('asks GitHub about a picked branch alone when the repo’s list was cut short without it', async () => {
    const { repo, deps, squashTip } = place()
    // The newest REPO_PR_LIMIT, none of them from t3/squash, whose #5 merged long ago.
    const newest: RepoPullRequest[] = Array.from({ length: REPO_PR_LIMIT }, (_, i) => ({
      number: 1000 + i,
      state: 'MERGED',
      head: 'z',
      url: `u${1000 + i}`,
      branch: `other-${i}`,
      base: 'main',
    }))
    const asked: string[] = []
    const cut: BranchDeps = {
      ...deps,
      pullRequests: async () => ({ ok: true, value: { prs: newest, cut: true } }),
      branchPullRequests: async (_repo, branch) => {
        asked.push(branch)
        return {
          ok: true,
          value: branch === 't3/squash' ? [{ number: 5, state: 'MERGED', head: squashTip, url: 'u5' }] : [],
        }
      },
    }
    const all = (await branchDetails(repo, cut))!
    expect(all.cut).toBe(true)
    expect(all.details.find((d) => d.name === 't3/squash')!.merged).toBeNull()
    // The whole list asks nothing more: one call a branch would take minutes on a big repo.
    expect(asked).toEqual([])
    const one = (await branchDetails(repo, cut, 't3/squash'))!
    expect(one.details).toHaveLength(1)
    expect(one.details[0]).toMatchObject({ name: 't3/squash', merged: { pr: 5 }, pr: { number: 5 } })
    expect(asked).toEqual(['t3/squash'])
    // Not cut short: the list is the answer, and nothing is asked.
    expect((await branchDetails(repo, deps, 'mine'))!.cut).toBe(false)
    expect(asked).toEqual(['t3/squash'])
    // Delete on GitHub sees it merged too, asking GitHub about it alone once, not twice (#585).
    expect(await deleteRemoteBranch(repo, 't3/squash', { ...cut, openPullRequests: deps.openPullRequests })).toBe(
      'origin/t3/squash',
    )
    expect(asked).toEqual(['t3/squash', 't3/squash'])
  })

  it('asks about a reused name alone when the cut list has its pull requests but none merged', async () => {
    const { repo, deps, squashTip } = place()
    // t3/squash's newer pull request was closed, and is listed; its older merged #5 fell off.
    const closed: RepoPullRequest = {
      number: 900,
      state: 'CLOSED',
      head: 'w',
      url: 'u900',
      branch: 't3/squash',
      base: 'main',
    }
    const asked: string[] = []
    const cut: BranchDeps = {
      ...deps,
      pullRequests: async () => ({ ok: true, value: { prs: [closed], cut: true } }),
      branchPullRequests: async (_repo, branch) => {
        asked.push(branch)
        return {
          ok: true,
          value: [
            { number: 900, state: 'CLOSED', head: 'w', url: 'u900' },
            { number: 5, state: 'MERGED', head: squashTip, url: 'u5' },
          ],
        }
      },
    }
    expect((await branchDetails(repo, cut, 't3/squash'))!.details[0]).toMatchObject({ merged: { pr: 5 } })
    expect(asked).toEqual(['t3/squash'])
    // One listed as merged is the answer: nothing more is asked.
    const listed: BranchDeps = {
      ...cut,
      pullRequests: async () => ({
        ok: true,
        value: { prs: [closed, { ...closed, number: 5, state: 'MERGED', head: squashTip, url: 'u5' }], cut: true },
      }),
    }
    expect((await branchDetails(repo, listed, 't3/squash'))!.details[0]).toMatchObject({ merged: { pr: 5 } })
    expect(asked).toEqual(['t3/squash'])
    // No answer about it alone keeps what the list had, rather than nothing.
    const failing: BranchDeps = {
      ...cut,
      branchPullRequests: async () => ({ ok: false, problem: 'offline', message: '' }),
    }
    expect((await branchDetails(repo, failing, 't3/squash'))!.details[0]).toMatchObject({
      merged: null,
      pr: { number: 900, state: 'CLOSED' },
    })
  })

  it('is null outside a repo', async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'branch-list-')))
    made.push(dir)
    expect(await branchDetails(dir, { ownDir: dir, home: dir })).toBeNull()
  })
})

describe('deleting a branch', () => {
  it('shows the commits only on it, and deletes it only when told to anyway', async () => {
    const { repo, deps } = place()
    expect(await commitsOnlyOn(repo, 'mine')).toMatchObject({ total: 1, commits: [{ subject: 'Mine' }] })
    const tip = git(repo, 'rev-parse', 'mine')
    await expect(deleteBranch(repo, 'mine', tip, deps)).rejects.toThrow('commits no other branch has')
    await deleteBranch(repo, 'mine', tip, deps, true)
    expect(git(repo, 'branch', '--list', 'mine')).toBe('')
  })

  it('deletes a squash-merged one, but not one that moved since, is checked out or is the default', async () => {
    const { repo, deps, squashTip } = place()
    await expect(deleteBranch(repo, 't3/squash', 'stale', deps)).rejects.toThrow('moved on')
    await deleteBranch(repo, 't3/squash', squashTip, deps)
    expect(git(repo, 'branch', '--list', 't3/squash')).toBe('')
    const abc = git(repo, 'rev-parse', 'pockagent/abc')
    await expect(deleteBranch(repo, 'pockagent/abc', abc, deps)).rejects.toThrow('checked out')
    await expect(deleteBranch(repo, 'main', git(repo, 'rev-parse', 'main'), deps, true)).rejects.toThrow('default')
  })

  it('keeps a branch committed to while GitHub was asked about it alone', async () => {
    const { repo, deps, squashTip } = place()
    // The repo's list cut short without t3/squash: deleting it asks GitHub about it alone, which
    // can take seconds. A commit lands on it meanwhile (Review 1b).
    const cut: BranchDeps = {
      ...deps,
      pullRequests: async () => ({ ok: true, value: { prs: [], cut: true } }),
      branchPullRequests: async () => {
        git(
          repo,
          'branch',
          '-f',
          't3/squash',
          git(repo, 'commit-tree', '-p', squashTip, '-m', 'Late', `${squashTip}^{tree}`),
        )
        return { ok: true, value: [{ number: 5, state: 'MERGED', head: squashTip, url: 'u5' }] }
      },
    }
    await expect(deleteBranch(repo, 't3/squash', squashTip, cut)).rejects.toThrow('moved on')
    expect(git(repo, 'log', '-1', '--format=%s', 't3/squash')).toBe('Late')
  })

  it('deletes a merged branch on the remote, never an unmerged one or one pushed to since', async () => {
    const { origin, repo, deps } = place()
    await expect(deleteRemoteBranch(repo, 'pushed', deps)).rejects.toThrow('GitHub would close')
    await expect(deleteRemoteBranch(repo, 'origin/theirs', deps)).rejects.toThrow('haven’t merged')
    await expect(deleteRemoteBranch(repo, 'done', deps)).rejects.toThrow('isn’t on the remote')
    expect(await deleteRemoteBranch(repo, 't3/squash', deps)).toBe('origin/t3/squash')
    expect(git(origin, 'branch', '--list', 't3/squash')).toBe('')
    // The local branch stays.
    expect(git(repo, 'branch', '--list', 't3/squash')).toContain('t3/squash')
  })

  it('deletes nothing on GitHub that GitHub can’t say is free of open pull requests', async () => {
    const { repo, deps } = place()
    const signedOut = { ok: false as const, problem: 'signed-out' as const, message: 'gh auth login' }
    await expect(
      deleteRemoteBranch(repo, 't3/squash', { ...deps, openPullRequests: async () => signedOut }),
    ).rejects.toThrow('gh is signed out')
    await expect(deleteRemoteBranch(repo, 't3/squash', { ...deps, openPullRequests: undefined })).rejects.toThrow(
      'isn’t installed',
    )
    // An old pull request into it, past the newest the repo's list has, still counts.
    await expect(
      deleteRemoteBranch(repo, 't3/squash', { ...deps, openPullRequests: async () => ({ ok: true, value: [41] }) }),
    ).rejects.toThrow('#41 needs t3/squash')
  })

  it('leases the push to the tip it checked', async () => {
    const { dir, origin, repo, deps } = place()
    // Someone pushes to t3/squash after it merged; this clone hasn't fetched.
    const other = join(dir, 'other')
    git(dir, 'clone', '-q', '-b', 't3/squash', origin, other)
    commit(other, 'late.txt', 'Late')
    git(other, 'push', '-q', 'origin', 't3/squash')
    await expect(deleteRemoteBranch(repo, 't3/squash', deps)).rejects.toThrow()
    expect(git(origin, 'branch', '--list', 't3/squash')).toContain('t3/squash')
    // Fetched, its new commit hasn't merged.
    git(repo, 'fetch', '-q', 'origin')
    await expect(deleteRemoteBranch(repo, 't3/squash', deps)).rejects.toThrow('haven’t merged')
  })
})

describe('worktreeCount', () => {
  it('counts the worktrees besides the repo’s own and the merged ones', async () => {
    const { repo, own, deps } = place()
    git(repo, 'worktree', 'add', '-q', join(own, 'repo-mine'), 'mine')
    expect(await worktreeCount(repo, deps)).toEqual({ worktrees: 2, merged: 1 })
  })
})

it('says who made a branch from its name', () => {
  expect(makerOfBranch('t3/x')).toBe('t3')
  expect(makerOfBranch('codex/x')).toBe('codex')
  expect(makerOfBranch('claude/x')).toBe('claude-code')
  expect(makerOfBranch('pockagent/abc')).toBe('pockagent')
  expect(makerOfBranch('feature')).toBeNull()
})
