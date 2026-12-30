import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { UpdateDone } from '@shared/git'
import { fixConflicts, type RoundReply } from './fix-conflicts'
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
    await expect(updateBranch(dir, null)).rejects.toThrow(/this copy never had: pushed from somewhere else/)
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

  it('doesn’t fill in a resolution git remembered (rerere): the agent still has to fix it', async () => {
    const { dir, other } = behind()
    commit(other, 'f.txt', 'main’s own f')
    git(other, 'push', '-q', 'origin', 'main')
    git(dir, 'config', 'rerere.enabled', 'true')
    git(dir, 'config', 'gc.auto', '0')
    git(dir, 'fetch', '-q')
    const before = git(dir, 'rev-parse', 'HEAD')
    // Resolved once by hand, which git records, then put back.
    expect(() => git(dir, '-c', 'core.editor=true', 'rebase', 'origin/main')).toThrow()
    writeFileSync(join(dir, 'f.txt'), 'both\n')
    git(dir, 'add', 'f.txt')
    git(dir, '-c', 'core.editor=true', 'rebase', '--continue')
    git(dir, 'reset', '-q', '--hard', before)
    // An agent that does nothing: with git's answer filled in, no markers would be left to stop it.
    const idle = async (): Promise<RoundReply> => ({ status: 'complete', text: 'Done.' })
    expect(await updateBranch(dir, null, { fix: (top) => fixConflicts(top, { ask: idle }) })).toMatchObject({
      state: 'conflicts',
      stopped: 'f.txt still has conflict markers.',
    })
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)
  })

  it('puts the branch back when the fix takes the base’s side, leaving a commit with nothing of its own (15.9 review)', async () => {
    const { origin, dir, other } = behind()
    commit(other, 'f.txt', 'main’s own f')
    git(other, 'push', '-q', 'origin', 'main')
    const before = git(dir, 'rev-parse', 'HEAD')
    const pushed = remoteTip(origin, 'feature')
    // The agent keeps main's side: git then drops the branch's only commit.
    const mains = async (): Promise<RoundReply> => {
      writeFileSync(join(dir, 'f.txt'), 'main’s own f')
      return { status: 'complete', text: 'Kept main’s.' }
    }
    expect(await updateBranch(dir, null, { fix: (top) => fixConflicts(top, { ask: mains }) })).toMatchObject({
      state: 'conflicts',
      stopped: expect.stringMatching(/^The fix left “Change f.txt” with no changes of its own/),
    })
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)
    expect(remoteTip(origin, 'feature')).toBe(pushed)
  })

  it('fixes a branch whose first commits are on the base already, squashed, which git drops (final review)', async () => {
    const { origin, dir, other } = behind()
    // The lower layer, two commits, squash-merged into main; then this branch's own commit conflicts.
    commit(dir, 'l1.txt', 'lower one', 'Lower one')
    commit(dir, 'l2.txt', 'lower two', 'Lower two')
    commit(dir, 'f.txt', 'feature, then more', 'Feature more')
    git(dir, 'push', '-q')
    git(other, 'pull', '-q')
    writeFileSync(join(other, 'l1.txt'), 'lower one')
    commit(other, 'l2.txt', 'lower two', 'Lower (#1)')
    commit(other, 'f.txt', 'main’s own f')
    git(other, 'push', '-q', 'origin', 'main')
    // Both of this branch's own commits conflict on f.txt: each round keeps both sides.
    const both = async ({ round }: { round: number }): Promise<RoundReply> => {
      writeFileSync(join(dir, 'f.txt'), `main’s own f, and round ${round}`)
      return { status: 'complete', text: 'Kept both.' }
    }
    const result = await updateBranch(dir, null, { fix: (top) => fixConflicts(top, { ask: both }) })
    expect(result).toMatchObject({ state: 'updated', done: { pushed: true, replayed: 2, fixed: { rounds: 2 } } })
    expect(remoteTip(origin, 'feature')).toBe(git(dir, 'rev-parse', 'HEAD'))
  })

  it('restacks past the old commits of the one below, squash-merged, replaying only its own (15.10a)', async () => {
    const { origin, dir, other } = behind()
    // feature (one commit) is the one below; chain-b, on it, adds its own.
    const below = git(dir, 'rev-parse', 'HEAD')
    git(dir, 'switch', '-qc', 'chain-b')
    commit(dir, 'own.txt', 'b’s own', 'B’s own')
    git(dir, 'push', '-q', '-u', 'origin', 'chain-b')
    // feature squash-merged into main as a new commit, with a change of its own in the same file.
    git(other, 'pull', '-q')
    commit(other, 'f.txt', 'feature, reviewed', 'Feature (#1)')
    git(other, 'push', '-q', 'origin', 'main')
    // A plain update replays feature's old commit too, which conflicts.
    expect(await updateBranch(dir, 'main')).toMatchObject({ state: 'conflicts', files: ['f.txt'] })
    const result = await updateBranch(dir, 'main', { past: { sha: below, pr: 1 } })
    expect(result).toMatchObject({ state: 'updated', done: { replayed: 1, pushed: true, past: { pr: 1 } } })
    expect(git(dir, 'log', '--format=%s', 'origin/main..HEAD')).toBe('B’s own')
    expect(remoteTip(origin, 'chain-b')).toBe(git(dir, 'rev-parse', 'HEAD'))
  })

  it('refuses a restack past commits the branch doesn’t have (15.10a)', async () => {
    const { dir, other } = behind()
    const elsewhere = git(other, 'rev-parse', 'origin/main')
    await expect(updateBranch(dir, 'main', { past: { sha: elsewhere, pr: 1 } })).rejects.toThrow(
      'feature here doesn’t have #1’s old commits, so it can’t be restacked past them.',
    )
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
      hold: async () => {
        seen.push(git(dir, 'rev-parse', 'HEAD') === before ? 'held before the rebase' : 'held late')
        return () =>
          void seen.push(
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
        hold: () => Promise.reject(new Error('A reply is running.')),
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

describe('updateBranch, after the 15.8 review', () => {
  it('says how many commits it pushed for the first time', async () => {
    const { origin, dir } = behind()
    commit(dir, 'wip.txt', 'not pushed yet', 'WIP')
    const { done } = (await updateBranch(dir, null)) as { done: UpdateDone }
    expect(done).toMatchObject({ replayed: 2, unpushed: 1, pushed: true })
    expect(git(origin, 'log', '--format=%s', 'feature')).toContain('WIP')
  })

  it('with `expect`, doesn’t update a branch with commits not pushed, which it would push and merge', async () => {
    const { origin, dir } = behind()
    const asked = git(dir, 'rev-parse', 'HEAD')
    commit(dir, 'wip.txt', 'not pushed yet', 'WIP')
    const here = git(dir, 'rev-parse', 'HEAD')
    await expect(updateBranch(dir, null, { expect: asked })).rejects.toMatchObject({
      message: 'feature has 1 commit here not pushed yet, which updating would push and merge.',
      later: true,
    })
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(here)
    expect(remoteTip(origin, 'feature')).toBe(asked)
  })

  it('knows the default branch from the remote, with no origin/HEAD here', async () => {
    const { origin, dir, other } = behind()
    git(other, 'switch', '-qc', 'develop')
    commit(other, 'd.txt', 'develop')
    git(other, 'push', '-q', 'origin', 'develop')
    git(dir, 'switch', '-q', 'main')
    git(dir, 'pull', '-q', '--ff-only')
    git(dir, 'remote', 'set-head', 'origin', '--delete')
    const main = remoteTip(origin, 'main')
    // A pull request from main into develop: main still isn't rewritten.
    await expect(updateBranch(dir, 'develop')).rejects.toThrow('pockagent doesn’t rewrite main')
    expect(remoteTip(origin, 'main')).toBe(main)
  })

  it('pushes only to the pull request’s branch', async () => {
    const { dir } = behind()
    await expect(updateBranch(dir, null, { upstream: 'other-name' })).rejects.toThrow(
      'feature pushes to origin/feature, not to other-name, the pull request’s branch.',
    )
  })

  it('doesn’t take its own commit, rebased here and not pushed, for someone else’s', async () => {
    // main changes a line near the branch's, so the rebased commit's patch-id isn't the old one's.
    const { origin, dir, other } = behind()
    commit(other, 's.txt', 'l1\nl2\nl3\nl4\nl5\nl6\nl7\n')
    git(other, 'push', '-q', 'origin', 'main')
    git(dir, 'fetch', '-q')
    git(dir, 'reset', '-q', '--hard', 'origin/main')
    commit(dir, 's.txt', 'l1\nl2\nl3\nl4 feature\nl5\nl6\nl7\n')
    git(dir, 'push', '-q', '-f')
    commit(other, 's.txt', 'l1 main\nl2\nl3\nl4\nl5\nl6\nl7\n')
    git(other, 'push', '-q', 'origin', 'main')
    writeFileSync(join(origin, 'hooks', 'pre-receive'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
    expect(await updateBranch(dir, null)).toMatchObject({ state: 'updated', done: { pushed: false } })
    rmSync(join(origin, 'hooks', 'pre-receive'))
    // main moves again; the next update goes, over the old copy on the remote.
    commit(other, 'z.txt', 'more')
    git(other, 'push', '-q', 'origin', 'main')
    const { done } = (await updateBranch(dir, null)) as { done: UpdateDone }
    expect(done).toMatchObject({ pushed: true, replayed: 1 })
    expect(remoteTip(origin, 'feature')).toBe(git(dir, 'rev-parse', 'HEAD'))
  })

  it('names the files of a conflict git once resolved (rerere), changing nothing', async () => {
    const { dir, other } = behind()
    git(dir, 'config', 'rerere.enabled', 'true')
    git(dir, 'config', 'rerere.autoUpdate', 'true')
    commit(other, 'f.txt', 'main’s f')
    git(other, 'push', '-q', 'origin', 'main')
    // The same conflict, resolved once by hand, which rerere remembers.
    git(dir, 'fetch', '-q')
    expect(() => git(dir, 'rebase', 'origin/main')).toThrow()
    writeFileSync(join(dir, 'f.txt'), 'resolved')
    git(dir, 'add', 'f.txt')
    git(dir, '-c', 'core.editor=true', 'rebase', '--continue')
    git(dir, 'reset', '-q', '--hard', 'origin/feature')
    const before = git(dir, 'rev-parse', 'HEAD')
    expect(await updateBranch(dir, null)).toEqual({
      state: 'conflicts',
      branch: 'feature',
      base: 'main',
      files: ['f.txt'],
    })
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)
    expect(git(dir, 'status', '--porcelain')).toBe('')
  })

  it('puts the branch back when asked to and the push fails, or it’s no longer wanted', async () => {
    const { origin, dir } = behind()
    const before = git(dir, 'rev-parse', 'HEAD')
    writeFileSync(join(origin, 'hooks', 'pre-receive'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
    const { done } = (await updateBranch(dir, null, { putBackIfPushFails: true })) as { done: UpdateDone }
    expect(done).toMatchObject({ pushed: false, putBack: true })
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)
    rmSync(join(origin, 'hooks', 'pre-receive'))
    await expect(updateBranch(dir, null, { stillWanted: () => false })).rejects.toMatchObject({ later: true })
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)
    expect(remoteTip(origin, 'feature')).toBe(before)
  })

  it('stops when the branch moved while it fetched', async () => {
    const { origin, dir } = behind()
    const before = git(dir, 'rev-parse', 'HEAD')
    await expect(
      updateBranch(dir, null, {
        hold: async () => {
          commit(dir, 'late.txt', 'made while it fetched')
          return () => {}
        },
      }),
    ).rejects.toMatchObject({ message: 'feature moved meanwhile, so nothing changed.', later: true })
    expect(remoteTip(origin, 'feature')).toBe(before)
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
