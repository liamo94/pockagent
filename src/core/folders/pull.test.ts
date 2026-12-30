import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { PullResult, UpdateResult } from '@shared/git'
import { pull, rebaseOnUpstream, type OfferKept } from './pull'
import { undoUpdate, underWay } from './update-branch'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const temp = (name: string): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), `pull-${name}-`)))
  made.push(dir)
  return dir
}
const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } }).trim()
const read = (dir: string, file: string): string => readFileSync(join(dir, file), 'utf8')
const subjects = (dir: string, range = 'HEAD'): string[] => git(dir, 'log', '--format=%s', range).split('\n')

const identity = (dir: string): void => {
  git(dir, 'config', 'user.email', 't@example.com')
  git(dir, 'config', 'user.name', 'T')
}

/** A repo with one commit on main pushed to a bare remote, and another clone of it. */
function repos(): { dir: string; origin: string; other: string } {
  const origin = temp('origin')
  git(origin, 'init', '-q', '--bare', '-b', 'main')
  const dir = temp('repo')
  git(dir, 'init', '-q', '-b', 'main')
  identity(dir)
  writeFileSync(join(dir, 'a.txt'), 'one\n')
  writeFileSync(join(dir, '.gitignore'), '.env\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-qm', 'First')
  git(dir, 'remote', 'add', 'origin', origin)
  git(dir, 'push', '-q', '-u', 'origin', 'main')
  const other = temp('other')
  git(other, 'clone', '-q', origin, '.')
  identity(other)
  return { dir, origin, other }
}

const commit = (dir: string, file: string, text: string, subject: string): void => {
  writeFileSync(join(dir, file), text)
  git(dir, 'add', '-f', file)
  git(dir, 'commit', '-qm', subject)
}

/** Pulls, expecting an offer to rebase, and resolves to it and what main keeps of it. */
async function offered(dir: string): Promise<OfferKept> {
  const { result, kept } = await pull(dir)
  expect(result.state).toBe('diverged')
  return kept!
}

const done = (result: UpdateResult) => {
  expect(result.state).toBe('updated')
  return (result as Extract<UpdateResult, { state: 'updated' }>).done
}

describe('Pull (15.10c)', () => {
  it('fast-forwards and counts what came in', async () => {
    const { dir, other } = repos()
    commit(other, 'b.txt', 'b\n', 'Theirs 1')
    commit(other, 'c.txt', 'c\n', 'Theirs 2')
    git(other, 'push', '-q')
    expect((await pull(dir)).result).toEqual<PullResult>({
      state: 'pulled',
      branch: 'main',
      upstream: 'origin/main',
      commits: 2,
    })
    expect((await pull(dir)).result).toMatchObject({ commits: 0 })
  })

  it('offers a rebase when both moved on, changing nothing, and Rebase replays yours', async () => {
    const { dir, other } = repos()
    commit(other, 'b.txt', 'b\n', 'Theirs')
    git(other, 'push', '-q')
    commit(dir, 'mine.txt', 'mine\n', 'Mine')
    const before = git(dir, 'rev-parse', 'HEAD')
    const kept = await offered(dir)
    expect(kept.offer).toMatchObject({
      branch: 'main',
      upstream: 'origin/main',
      incoming: 1,
      replay: [{ subject: 'Mine' }],
      replaying: 1,
      leavingOut: 0,
      merges: false,
      alsoOn: [],
      uncommitted: [],
    })
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)

    const rebased = done(await rebaseOnUpstream(kept))
    expect(subjects(dir)).toEqual(['Mine', 'Theirs', 'First'])
    expect(rebased).toMatchObject({ replayed: 1, pushed: false, base: 'origin/main', pulled: { incoming: 1 } })
    // Nothing pushed: the remote is as the other clone left it.
    expect(subjects(dir, 'origin/main')).toEqual(['Theirs', 'First'])

    // Undo puts it back, here only.
    expect(await undoUpdate(rebased)).toEqual({ pushed: false })
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)
  })

  it('neither lists nor replays a commit whose change the upstream has (critic)', async () => {
    const { dir, other } = repos()
    commit(other, 'g.txt', 'g\n', 'Add g')
    const same = git(other, 'rev-parse', 'HEAD')
    commit(other, 'g.txt', 'g changed\n', 'Change g')
    git(other, 'push', '-q')
    commit(dir, 'mine.txt', 'mine\n', 'Mine')
    git(dir, 'fetch', '-q', join(other, '.git'), same)
    git(dir, 'cherry-pick', 'FETCH_HEAD')
    const kept = await offered(dir)
    expect(kept.offer.replay.map((c) => c.subject)).toEqual(['Mine'])
    done(await rebaseOnUpstream(kept))
    expect(subjects(dir)).toEqual(['Mine', 'Change g', 'Add g', 'First'])
    expect(read(dir, 'g.txt')).toBe('g changed\n')
  })

  it('leaves out, and names, commits a force push dropped from the upstream', async () => {
    const { dir, other } = repos()
    commit(other, 'bad.txt', 'bad\n', 'Bad')
    git(other, 'push', '-q')
    expect((await pull(dir)).result).toMatchObject({ commits: 1 })
    git(other, 'reset', '-q', '--hard', 'HEAD~1')
    commit(other, 'good.txt', 'good\n', 'Good')
    git(other, 'push', '-qf')
    commit(dir, 'mine.txt', 'mine\n', 'Mine')
    const kept = await offered(dir)
    expect(kept.offer).toMatchObject({ replay: [{ subject: 'Mine' }], leftOut: [{ subject: 'Bad' }], leavingOut: 1 })
    done(await rebaseOnUpstream(kept))
    expect(subjects(dir)).toEqual(['Mine', 'Good', 'First'])
  })

  it('never writes over an ignored file the upstream started tracking', async () => {
    const { dir, other } = repos()
    commit(other, '.env', 'THEIRS=1\n', 'Track .env')
    git(other, 'push', '-q')
    writeFileSync(join(dir, '.env'), 'SECRET=mine\n')
    await expect(pull(dir)).rejects.toThrow('.env here would be written over by origin/main’s copy')
    expect(read(dir, '.env')).toBe('SECRET=mine\n')
    // And the rebase, when both moved on.
    commit(dir, 'mine.txt', 'mine\n', 'Mine')
    const kept = await offered(dir)
    await expect(rebaseOnUpstream(kept)).rejects.toThrow('.env here would be written over by origin/main’s copy')
    expect(read(dir, '.env')).toBe('SECRET=mine\n')
    expect(subjects(dir)).toEqual(['Mine', 'First'])
  })

  it('names your changes a fast-forward would lose, and stashes nothing', async () => {
    const { dir, other } = repos()
    commit(other, 'a.txt', 'theirs\n', 'Theirs')
    git(other, 'push', '-q')
    git(dir, 'config', 'merge.autoStash', 'true')
    writeFileSync(join(dir, 'a.txt'), 'mine\n')
    await expect(pull(dir)).rejects.toThrow('Your changes to a.txt would be lost pulling. Commit or stash them first.')
    expect(read(dir, 'a.txt')).toBe('mine\n')
    expect(git(dir, 'stash', 'list')).toBe('')
  })

  it('names the files not committed in the offer, staged or not, as Rebase would refuse (Review 3)', async () => {
    const { dir, other } = repos()
    commit(other, 'b.txt', 'b\n', 'Theirs')
    git(other, 'push', '-q')
    commit(dir, 'mine.txt', 'mine\n', 'Mine')
    writeFileSync(join(dir, 'mine.txt'), 'changed\n')
    writeFileSync(join(dir, 'staged.txt'), 'new\n')
    git(dir, 'add', 'staged.txt')
    writeFileSync(join(dir, 'untracked.txt'), 'x\n')
    expect((await offered(dir)).offer.uncommitted).toEqual(['mine.txt', 'staged.txt'])
  })

  it('puts everything back on a conflict with no chat to fix it', async () => {
    const { dir, other } = repos()
    commit(other, 'a.txt', 'theirs\n', 'Theirs')
    git(other, 'push', '-q')
    commit(dir, 'a.txt', 'mine\n', 'Mine')
    const before = git(dir, 'rev-parse', 'HEAD')
    const result = await rebaseOnUpstream(await offered(dir))
    expect(result).toEqual({ state: 'conflicts', branch: 'main', base: 'origin/main', files: ['a.txt'] })
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)
    expect(await underWay(dir)).toBeNull()
  })

  it('refuses once what it offered has changed', async () => {
    const { dir, other } = repos()
    commit(other, 'b.txt', 'b\n', 'Theirs')
    git(other, 'push', '-q')
    commit(dir, 'mine.txt', 'mine\n', 'Mine')
    // The upstream fetched again since, further on.
    let kept = await offered(dir)
    commit(other, 'c.txt', 'c\n', 'Theirs again')
    git(other, 'push', '-q')
    git(dir, 'fetch', '-q')
    await expect(rebaseOnUpstream(kept)).rejects.toThrow('origin/main has moved since it was fetched. Pull again.')
    // A commit made since.
    kept = await offered(dir)
    commit(dir, 'more.txt', 'more\n', 'More')
    await expect(rebaseOnUpstream(kept)).rejects.toThrow('main has moved since. Pull again.')
    // Another branch checked out since, even at the same commit.
    kept = await offered(dir)
    git(dir, 'switch', '-qc', 'copy')
    await expect(rebaseOnUpstream(kept)).rejects.toThrow('The folder isn’t on main any more. Pull again.')
  })

  it('offers no rebase for a branch with merge commits of its own', async () => {
    const { dir, other } = repos()
    commit(other, 'b.txt', 'b\n', 'Theirs')
    git(other, 'push', '-q')
    git(dir, 'switch', '-qc', 'side')
    commit(dir, 'side.txt', 'side\n', 'Side')
    git(dir, 'switch', '-q', 'main')
    commit(dir, 'mine.txt', 'mine\n', 'Mine')
    git(dir, 'merge', '-q', '--no-ff', '-m', 'Merge side', 'side')
    const kept = await offered(dir)
    expect(kept.offer.merges).toBe(true)
    await expect(rebaseOnUpstream(kept)).rejects.toThrow(/merge commits of its own/)
  })

  it('says which other branches keep the old copies', async () => {
    const { dir, other } = repos()
    commit(other, 'b.txt', 'b\n', 'Theirs')
    git(other, 'push', '-q')
    commit(dir, 'mine.txt', 'mine\n', 'Mine')
    git(dir, 'branch', 'feat')
    git(dir, 'push', '-q', 'origin', 'feat')
    expect((await offered(dir)).offer.alsoOn).toEqual(['feat', 'origin/feat'])
  })

  it('says when there’s no upstream, or it’s gone, and pulls from a local one', async () => {
    const { dir, other } = repos()
    git(dir, 'switch', '-qc', 'local-only')
    await expect(pull(dir)).rejects.toThrow('local-only has no upstream to pull from. Push it first.')

    git(dir, 'push', '-q', '-u', 'origin', 'local-only')
    git(other, 'push', '-q', 'origin', '--delete', 'local-only')
    await expect(pull(dir)).rejects.toThrow('origin/local-only is gone from origin')

    git(dir, 'switch', '-q', 'main')
    git(dir, 'switch', '-qc', 'tracks-main', '--track', 'main')
    git(dir, 'switch', '-q', 'main')
    commit(dir, 'b.txt', 'b\n', 'On main')
    git(dir, 'switch', '-q', 'tracks-main')
    expect((await pull(dir)).result).toEqual({ state: 'pulled', branch: 'tracks-main', upstream: 'main', commits: 1 })
    expect(existsSync(join(dir, 'b.txt'))).toBe(true)
  })
})
