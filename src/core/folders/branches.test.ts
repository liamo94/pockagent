import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { branchStatus, listBranches, newBranch, parseStatus, pullBranch } from './branches'
import { switchTo } from './stash-switch'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const temp = (name: string): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), `branches-${name}-`)))
  made.push(dir)
  return dir
}
const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' })

const identity = (dir: string) => {
  git(dir, 'config', 'user.email', 't@example.com')
  git(dir, 'config', 'user.name', 'T')
}

/** A repo with one commit on main pushed to a bare remote, and the remote's folder. */
function repo(): { dir: string; origin: string } {
  const origin = temp('origin')
  git(origin, 'init', '-q', '--bare', '-b', 'main')
  const dir = temp('repo')
  git(dir, 'init', '-q', '-b', 'main')
  identity(dir)
  writeFileSync(join(dir, 'a.txt'), 'one')
  git(dir, 'add', '.')
  git(dir, 'commit', '-qm', 'First')
  git(dir, 'remote', 'add', 'origin', origin)
  git(dir, 'push', '-q', '-u', 'origin', 'main')
  return { dir, origin }
}

/** Another clone of `origin` that pushes `count` commits to main. */
function pushFromElsewhere(origin: string, count: number) {
  const other = temp('other')
  git(other, 'clone', '-q', origin, '.')
  identity(other)
  for (let n = 0; n < count; n++) {
    writeFileSync(join(other, `b${n}.txt`), String(n))
    git(other, 'add', '.')
    git(other, 'commit', '-qm', `Commit ${n}`)
  }
  git(other, 'push', '-q')
}

describe('parseStatus', () => {
  it('reads the branch, its upstream, how far apart they are and what changed', () => {
    const out = [
      '# branch.oid 0123456789abcdef',
      '# branch.head feature',
      '# branch.upstream origin/feature',
      '# branch.ab +2 -3',
      '1 .M N... 100644 100644 100644 abc abc a.txt',
      '2 R. N... 100644 100644 100644 abc abc R100 new.txt',
      'old.txt',
      '? untracked.txt',
      '',
    ].join('\0')
    expect(parseStatus(out)).toEqual({
      branch: 'feature',
      commit: '0123456',
      upstream: 'origin/feature',
      ahead: 2,
      behind: 3,
      changed: 3,
    })
  })

  it('says when HEAD is detached, and when there are no commits yet', () => {
    expect(parseStatus('# branch.oid abcdef1234\0# branch.head (detached)\0')).toMatchObject({
      branch: null,
      commit: 'abcdef1',
    })
    expect(parseStatus('# branch.oid (initial)\0# branch.head main\0')).toMatchObject({ branch: 'main', commit: null })
  })
})

describe('the folder’s branch', () => {
  it('is null outside a repo', async () => {
    expect(await branchStatus(temp('plain'))).toBeNull()
    expect(await listBranches(temp('plain'))).toEqual([])
  })

  it('never runs a command the repo’s own config names as its fsmonitor', async () => {
    const { dir } = repo()
    const ran = join(temp('marker'), 'ran')
    git(dir, 'config', 'core.fsmonitor', `touch ${ran}; false`)
    // git itself runs it, which is what linking a downloaded repo mustn't do.
    execFileSync('git', ['status'], { cwd: dir, stdio: 'ignore' })
    expect(existsSync(ran)).toBe(true)
    rmSync(ran)
    expect(await branchStatus(dir)).toMatchObject({ branch: 'main' })
    await listBranches(dir)
    expect(existsSync(ran)).toBe(false)
  })

  it('counts what’s changed and what’s to push, from a folder inside the repo', async () => {
    const { dir } = repo()
    writeFileSync(join(dir, 'a.txt'), 'two')
    git(dir, 'commit', '-qam', 'Second')
    writeFileSync(join(dir, 'new.txt'), 'new')
    git(dir, 'switch', '-q', '-c', 'unused')
    git(dir, 'switch', '-q', 'main')
    expect(await branchStatus(dir)).toMatchObject({
      root: dir,
      branch: 'main',
      upstream: 'origin/main',
      ahead: 1,
      behind: 0,
      changed: 1,
    })
  })

  it('lists the current branch first, then local ones, then ones only on the remote', async () => {
    const { dir, origin } = repo()
    const other = temp('other')
    git(other, 'clone', '-q', origin, '.')
    git(other, 'push', '-q', 'origin', 'main:theirs')
    git(dir, 'switch', '-q', '-c', 'mine')
    git(dir, 'fetch', '-q')
    const branches = await listBranches(dir)
    expect(branches.map((b) => [b.name, b.current, b.remote])).toEqual([
      ['mine', true, false],
      ['main', false, false],
      ['origin/theirs', false, true],
    ])
  })

  it('names the worktree a branch is checked out in', async () => {
    const { dir } = repo()
    const tree = join(temp('trees'), 'wt')
    git(dir, 'worktree', 'add', '-q', '-b', 'side', tree)
    const side = (await listBranches(dir)).find((b) => b.name === 'side')
    expect(side?.elsewhere).toBe(realpathSync(tree))
    // From the worktree, it's the current one there.
    expect((await listBranches(tree)).find((b) => b.name === 'side')).toMatchObject({ current: true, elsewhere: null })
    await expect(switchTo(dir, { name: 'side', remote: false })).rejects.toThrow(/already (used|checked out)/)
  })
})

describe('switching, making and pulling branches', () => {
  it('switches to a local branch, and to one only on the remote, tracking it', async () => {
    const { dir, origin } = repo()
    const other = temp('other')
    git(other, 'clone', '-q', origin, '.')
    git(other, 'push', '-q', 'origin', 'main:theirs')
    git(dir, 'fetch', '-q')
    await newBranch(dir, 'feature')
    expect((await branchStatus(dir))?.branch).toBe('feature')
    expect(await switchTo(dir, { name: 'main', remote: false })).toEqual({ state: 'switched', branch: 'main' })
    expect((await branchStatus(dir))?.branch).toBe('main')
    expect(await switchTo(dir, { name: 'origin/theirs', remote: true })).toMatchObject({ branch: 'theirs' })
    expect(await branchStatus(dir)).toMatchObject({ branch: 'theirs', upstream: 'origin/theirs' })
  })

  it('won’t lose your changes switching, saying so', async () => {
    const { dir } = repo()
    git(dir, 'switch', '-q', '-c', 'other')
    writeFileSync(join(dir, 'a.txt'), 'on other')
    git(dir, 'commit', '-qam', 'Other')
    git(dir, 'switch', '-q', 'main')
    writeFileSync(join(dir, 'a.txt'), 'my change')
    expect(await switchTo(dir, { name: 'other', remote: false })).toEqual({
      state: 'in-the-way',
      branch: 'other',
      files: ['a.txt'],
      ignored: [],
    })
    expect((await branchStatus(dir))?.branch).toBe('main')
  })

  it('turns down a branch name git wouldn’t take', async () => {
    const { dir } = repo()
    await expect(newBranch(dir, 'two words')).rejects.toThrow(/spaces/)
    await expect(newBranch(dir, '-f')).rejects.toThrow(/won’t take/)
    await expect(newBranch(dir, 'main')).rejects.toThrow(/already exists/)
  })

  it('pulls new commits by fast-forwarding, and counts them', async () => {
    const { dir, origin } = repo()
    pushFromElsewhere(origin, 2)
    expect(await pullBranch(dir)).toEqual({ branch: 'main', upstream: 'origin/main', commits: 2 })
    expect(await pullBranch(dir)).toMatchObject({ commits: 0 })
  })

  it('won’t make a merge when both sides moved on', async () => {
    const { dir, origin } = repo()
    pushFromElsewhere(origin, 1)
    writeFileSync(join(dir, 'mine.txt'), 'mine')
    git(dir, 'add', '.')
    git(dir, 'commit', '-qm', 'Mine')
    await expect(pullBranch(dir)).rejects.toThrow(/both moved on/)
    expect(git(dir, 'log', '--format=%s').trim().split('\n')).toEqual(['Mine', 'First'])
  })

  it('says when there’s no upstream to pull from', async () => {
    const { dir } = repo()
    git(dir, 'switch', '-q', '-c', 'local-only')
    await expect(pullBranch(dir)).rejects.toThrow(/no upstream/)
  })
})
