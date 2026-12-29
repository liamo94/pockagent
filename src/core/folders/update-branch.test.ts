import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { UpdateDone } from '@shared/git'
import { undoUpdate, updateBranch } from './update-branch'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const temp = (name: string): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), `update-${name}-`)))
  made.push(dir)
  return dir
}
const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

function clone(origin: string): string {
  const dir = temp('clone')
  git(dir, 'clone', '-q', origin, '.')
  git(dir, 'config', 'user.email', 't@example.com')
  git(dir, 'config', 'user.name', 'T')
  return dir
}

function commit(dir: string, file: string, text: string, message = `Change ${file}`): string {
  writeFileSync(join(dir, file), text)
  git(dir, 'add', '.')
  git(dir, 'commit', '-qm', message)
  return git(dir, 'rev-parse', 'HEAD')
}

/**
 * A remote with main, a clone on `feature` (pushed, one commit), and main moved on since by
 * someone else: the feature branch is behind.
 */
function behind(): { origin: string; dir: string; other: string } {
  const origin = temp('origin')
  git(origin, 'init', '-q', '--bare', '-b', 'main')
  const dir = clone(origin)
  git(dir, 'switch', '-qc', 'main')
  commit(dir, 'a.txt', 'one')
  git(dir, 'push', '-q', '-u', 'origin', 'main')
  git(dir, 'remote', 'set-head', 'origin', 'main')
  git(dir, 'switch', '-qc', 'feature')
  commit(dir, 'f.txt', 'feature')
  git(dir, 'push', '-q', '-u', 'origin', 'feature')
  const other = clone(origin)
  commit(other, 'b.txt', 'main moved')
  git(other, 'push', '-q', 'origin', 'main')
  return { origin, dir, other }
}

const remoteTip = (origin: string, branch: string): string => git(origin, 'rev-parse', `refs/heads/${branch}`)

describe('updateBranch', () => {
  it('replays the branch on its base’s latest and pushes it over the old one', async () => {
    const { origin, dir } = behind()
    const before = git(dir, 'rev-parse', 'HEAD')
    const result = await updateBranch(dir, null)
    expect(result.state).toBe('updated')
    const done = (result as { done: UpdateDone }).done
    expect(done).toMatchObject({ base: 'main', replayed: 1, pushed: true, remote: 'origin' })
    const after = git(dir, 'rev-parse', 'HEAD')
    expect(after).not.toBe(before)
    expect(git(dir, 'merge-base', '--is-ancestor', remoteTip(origin, 'main'), 'HEAD')).toBe('')
    expect(remoteTip(origin, 'feature')).toBe(after)
    expect(done).toMatchObject({ branch: 'feature', upstream: 'feature', before, after, remoteBefore: before })
  })

  it('says so when the branch already has its base', async () => {
    const { dir } = behind()
    await updateBranch(dir, null)
    expect(await updateBranch(dir, null)).toEqual({ state: 'current', branch: 'feature', base: 'main' })
  })

  it('never rewrites the default branch', async () => {
    const { dir } = behind()
    git(dir, 'switch', '-q', 'main')
    await expect(updateBranch(dir, null)).rejects.toThrow(/doesn’t rewrite main/)
  })

  it('never rewrites a branch that pushes to the default branch', async () => {
    const { dir } = behind()
    git(dir, 'switch', '-qc', 'tracks-main', '--track', 'origin/main')
    await expect(updateBranch(dir, null)).rejects.toThrow(/doesn’t rewrite tracks-main/)
  })

  it('refuses with changes not committed', async () => {
    const { dir } = behind()
    writeFileSync(join(dir, 'f.txt'), 'edited')
    await expect(updateBranch(dir, null)).rejects.toThrow(/changes not committed/)
  })

  it('refuses a branch someone else pushed to, and changes nothing', async () => {
    const { origin, dir, other } = behind()
    git(other, 'fetch', '-q')
    git(other, 'switch', '-q', 'feature')
    commit(other, 'g.txt', 'theirs')
    git(other, 'push', '-q')
    const before = git(dir, 'rev-parse', 'HEAD')
    const theirs = remoteTip(origin, 'feature')
    await expect(updateBranch(dir, null)).rejects.toThrow(/someone else pushed/)
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)
    expect(remoteTip(origin, 'feature')).toBe(theirs)
  })

  it('doesn’t count an older copy of its own commit on the remote as someone else’s', async () => {
    const { origin, dir } = behind()
    // Rebased here, not pushed: the remote has the old copy of the same change.
    git(dir, 'fetch', '-q')
    git(dir, 'rebase', '-q', 'origin/main')
    const result = await updateBranch(dir, null)
    expect(result.state).toBe('current')
    expect(remoteTip(origin, 'feature')).not.toBe(git(dir, 'rev-parse', 'HEAD'))
  })

  it('stops at a conflict, puts everything back and names the files', async () => {
    const { origin, dir, other } = behind()
    commit(other, 'f.txt', 'main’s own f')
    git(other, 'push', '-q', 'origin', 'main')
    const before = git(dir, 'rev-parse', 'HEAD')
    const pushed = remoteTip(origin, 'feature')
    expect(await updateBranch(dir, null)).toEqual({
      state: 'conflicts',
      branch: 'feature',
      base: 'main',
      files: ['f.txt'],
    })
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)
    expect(git(dir, 'status', '--porcelain')).toBe('')
    expect(remoteTip(origin, 'feature')).toBe(pushed)
  })

  it('updates a branch never pushed without pushing it', async () => {
    const { origin, dir } = behind()
    git(dir, 'switch', '-qc', 'local-only', '--no-track', 'origin/main')
    commit(dir, 'l.txt', 'local')
    const result = await updateBranch(dir, null)
    expect(result).toMatchObject({ state: 'updated', done: { pushed: false, replayed: 1 } })
    expect(() => remoteTip(origin, 'local-only')).toThrow()
  })

  it('moves only this branch, whatever rebase.updateRefs says', async () => {
    const { origin, dir } = behind()
    git(dir, 'config', 'rebase.updateRefs', 'true')
    git(dir, 'branch', 'mid', 'HEAD')
    commit(dir, 'f2.txt', 'more')
    git(dir, 'push', '-q')
    const mid = git(dir, 'rev-parse', 'mid')
    expect(await updateBranch(dir, null)).toMatchObject({ state: 'updated', done: { replayed: 2, pushed: true } })
    expect(git(dir, 'rev-parse', 'mid')).toBe(mid)
    expect(remoteTip(origin, 'feature')).toBe(git(dir, 'rev-parse', 'HEAD'))
  })

  it('runs none of the repo’s hooks', async () => {
    const { dir } = behind()
    const hooks = join(dir, '.git', 'hooks')
    for (const hook of ['post-rewrite', 'post-checkout', 'pre-push', 'pre-rebase']) {
      writeFileSync(join(hooks, hook), `#!/bin/sh\ntouch "${join(dir, `ran-${hook}`)}"\nexit 1\n`, { mode: 0o755 })
    }
    expect(await updateBranch(dir, null)).toMatchObject({ state: 'updated', done: { pushed: true } })
    expect(git(dir, 'status', '--porcelain', '--untracked-files=all')).toBe('')
  })

  it('puts everything back when the rebase stops for something else', async () => {
    const { origin, dir } = behind()
    git(dir, 'config', 'commit.gpgsign', 'true')
    git(dir, 'config', 'gpg.program', 'false')
    const before = git(dir, 'rev-parse', 'HEAD')
    await expect(updateBranch(dir, null)).rejects.toThrow(/^git rebase: /)
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)
    expect(git(dir, 'branch', '--show-current')).toBe('feature')
    expect(remoteTip(origin, 'feature')).toBe(before)
  })

  it('refuses a branch with merge commits of its own', async () => {
    const { dir } = behind()
    git(dir, 'switch', '-qc', 'side', 'HEAD~1')
    commit(dir, 's.txt', 'side')
    git(dir, 'switch', '-q', 'feature')
    git(dir, 'merge', '-q', '--no-ff', '-m', 'Merge side', 'side')
    await expect(updateBranch(dir, null)).rejects.toThrow(/merge commits/)
  })

  it('holds the folder from just before the rebase until the push is done', async () => {
    const { origin, dir } = behind()
    const before = git(dir, 'rev-parse', 'HEAD')
    const seen: string[] = []
    await updateBranch(dir, null, {
      hold: () => {
        seen.push(git(dir, 'rev-parse', 'HEAD') === before ? 'held before the rebase' : 'held late')
        return () =>
          seen.push(
            remoteTip(origin, 'feature') === git(dir, 'rev-parse', 'HEAD') ? 'released once pushed' : 'released early',
          )
      },
    })
    expect(seen).toEqual(['held before the rebase', 'released once pushed'])
  })

  it('changes nothing when the hold refuses', async () => {
    const { origin, dir } = behind()
    const before = git(dir, 'rev-parse', 'HEAD')
    await expect(
      updateBranch(dir, null, {
        hold: () => {
          throw new Error('A reply is running.')
        },
      }),
    ).rejects.toThrow('A reply is running.')
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)
    expect(remoteTip(origin, 'feature')).toBe(before)
  })

  it('updates onto a base that isn’t the default branch', async () => {
    const { origin, dir } = behind()
    git(dir, 'switch', '-qc', 'upper')
    commit(dir, 'u.txt', 'upper')
    git(dir, 'push', '-q', '-u', 'origin', 'upper')
    git(dir, 'switch', '-q', 'feature')
    commit(dir, 'f2.txt', 'more on feature')
    git(dir, 'push', '-q')
    git(dir, 'switch', '-q', 'upper')
    const result = await updateBranch(dir, 'feature')
    expect(result).toMatchObject({ state: 'updated', done: { base: 'feature', pushed: true } })
    expect(git(origin, 'merge-base', '--is-ancestor', 'feature', 'upper')).toBe('')
  })
})

describe('undoUpdate', () => {
  it('puts the branch back, here and on the remote', async () => {
    const { origin, dir } = behind()
    const before = git(dir, 'rev-parse', 'HEAD')
    const { done } = (await updateBranch(dir, null)) as { done: UpdateDone }
    expect(await undoUpdate(done)).toEqual({ pushed: true })
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)
    expect(remoteTip(origin, 'feature')).toBe(before)
  })

  it('changes nothing when someone pushed since', async () => {
    const { origin, dir, other } = behind()
    const { done } = (await updateBranch(dir, null)) as { done: UpdateDone }
    git(other, 'fetch', '-q')
    git(other, 'switch', '-q', 'feature')
    git(other, 'reset', '-q', '--hard', 'origin/feature')
    commit(other, 'g.txt', 'theirs')
    git(other, 'push', '-q')
    const theirs = remoteTip(origin, 'feature')
    const here = git(dir, 'rev-parse', 'HEAD')
    await expect(undoUpdate(done)).rejects.toThrow()
    expect(remoteTip(origin, 'feature')).toBe(theirs)
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(here)
  })

  it('refuses once the branch has new commits here', async () => {
    const { dir } = behind()
    const { done } = (await updateBranch(dir, null)) as { done: UpdateDone }
    commit(dir, 'h.txt', 'new')
    await expect(undoUpdate(done)).rejects.toThrow(/new commits since/)
  })
})
