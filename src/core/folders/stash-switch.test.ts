import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { bringBack, inTheWay, keptOn, stashAndSwitch, switchTo } from './stash-switch'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } }).trim()
const read = (dir: string, file: string): string => readFileSync(join(dir, file), 'utf8')

/** A repo on main, and `other`, a branch whose a.txt differs, so changes to it are in the way. */
function repo(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'stash-switch-')))
  made.push(dir)
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.email', 't@example.com')
  git(dir, 'config', 'user.name', 'T')
  writeFileSync(join(dir, 'a.txt'), 'one\n')
  writeFileSync(join(dir, '.gitignore'), '.env\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-qm', 'First')
  git(dir, 'switch', '-qc', 'other')
  writeFileSync(join(dir, 'a.txt'), 'other’s\n')
  git(dir, 'commit', '-qam', 'Other')
  git(dir, 'switch', '-q', 'main')
  return dir
}

describe('switching with changes in the way (15.10b)', () => {
  it('stashes them, switches, and brings them back on the way back', async () => {
    const dir = repo()
    writeFileSync(join(dir, 'a.txt'), 'mine\n')
    writeFileSync(join(dir, 'notes.txt'), 'not tracked\n')
    expect(await switchTo(dir, { name: 'other', remote: false })).toEqual({
      state: 'in-the-way',
      branch: 'other',
      files: ['a.txt'],
      ignored: [],
    })
    expect(await stashAndSwitch(dir, { name: 'other', remote: false })).toEqual({
      state: 'switched',
      branch: 'other',
      stashed: { from: 'main', files: 2 },
    })
    expect(read(dir, 'a.txt')).toBe('other’s\n')
    expect(existsSync(join(dir, 'notes.txt'))).toBe(false)
    // Back on main, they're offered back.
    const back = await switchTo(dir, { name: 'main', remote: false })
    expect(back).toMatchObject({ state: 'switched', branch: 'main', kept: { branch: 'main', files: 2 } })
    const sha = (back as { kept: { sha: string } }).kept.sha
    expect(await bringBack(dir, sha)).toEqual({ files: 2, unstaged: false })
    expect(read(dir, 'a.txt')).toBe('mine\n')
    expect(read(dir, 'notes.txt')).toBe('not tracked\n')
    expect(git(dir, 'stash', 'list')).toBe('')
    expect(await keptOn(dir, 'main')).toBeNull()
  })

  it('never writes over an ignored file the other branch tracks, saying so', async () => {
    const dir = repo()
    git(dir, 'switch', '-q', 'other')
    writeFileSync(join(dir, '.env'), 'theirs\n')
    git(dir, 'add', '-f', '.env')
    git(dir, 'commit', '-qm', 'Track .env')
    git(dir, 'switch', '-q', 'main')
    writeFileSync(join(dir, '.env'), 'SECRET=mine\n')
    expect(await switchTo(dir, { name: 'other', remote: false })).toEqual({
      state: 'in-the-way',
      branch: 'other',
      files: ['.env'],
      ignored: ['.env'],
    })
    expect(read(dir, '.env')).toBe('SECRET=mine\n')
  })

  it('brings back only onto a clean tree, and not at all when they’d conflict, keeping the stash', async () => {
    const dir = repo()
    writeFileSync(join(dir, 'a.txt'), 'mine\n')
    await stashAndSwitch(dir, { name: 'other', remote: false })
    await switchTo(dir, { name: 'main', remote: false })
    const sha = (await keptOn(dir, 'main'))!.sha
    writeFileSync(join(dir, 'b.txt'), 'something else\n')
    await expect(bringBack(dir, sha)).rejects.toThrow(/There are changes here already/)
    rmSync(join(dir, 'b.txt'))
    // main moves on, changing the same line.
    writeFileSync(join(dir, 'a.txt'), 'main moved\n')
    git(dir, 'commit', '-qam', 'Main moved')
    await expect(bringBack(dir, sha)).rejects.toThrow(/They’d conflict with what’s here now, in a.txt. Nothing changed/)
    expect(read(dir, 'a.txt')).toBe('main moved\n')
    expect(git(dir, 'status', '--porcelain')).toBe('')
    expect(git(dir, 'stash', 'list', '--format=%H')).toBe(sha)
  })

  it('brings back onto a branch moved on elsewhere, when the dry run says it applies', async () => {
    const dir = repo()
    writeFileSync(join(dir, 'a.txt'), 'mine\n')
    await stashAndSwitch(dir, { name: 'other', remote: false })
    await switchTo(dir, { name: 'main', remote: false })
    writeFileSync(join(dir, 'c.txt'), 'new on main\n')
    git(dir, 'add', 'c.txt')
    git(dir, 'commit', '-qm', 'Main adds c')
    await bringBack(dir, (await keptOn(dir, 'main'))!.sha)
    expect(read(dir, 'a.txt')).toBe('mine\n')
  })

  it('drops its own stash even when another was pushed on top meanwhile', async () => {
    const dir = repo()
    writeFileSync(join(dir, 'a.txt'), 'mine\n')
    await stashAndSwitch(dir, { name: 'other', remote: false })
    // Someone else's, from another worktree, newer than ours.
    writeFileSync(join(dir, 'z.txt'), 'theirs\n')
    git(dir, 'stash', 'push', '-q', '-u', '-m', 'someone else')
    const theirs = git(dir, 'rev-parse', 'stash@{0}')
    await switchTo(dir, { name: 'main', remote: false })
    await bringBack(dir, (await keptOn(dir, 'main'))!.sha)
    expect(git(dir, 'stash', 'list', '--format=%H %gs')).toBe(`${theirs} On other: someone else`)
  })

  it('won’t stash on no branch, and puts them back when the switch fails anyway', async () => {
    const dir = repo()
    git(dir, 'switch', '-q', '--detach')
    writeFileSync(join(dir, 'a.txt'), 'mine\n')
    await expect(stashAndSwitch(dir, { name: 'other', remote: false })).rejects.toThrow(/isn’t on a branch/)
    git(dir, 'switch', '-q', 'main')
    await expect(stashAndSwitch(dir, { name: 'nowhere', remote: false })).rejects.toThrow(
      /Couldn’t switch .*Your changes are back as they were/,
    )
    expect(read(dir, 'a.txt')).toBe('mine\n')
    expect(git(dir, 'stash', 'list')).toBe('')
  })
})

describe('inTheWay', () => {
  it('reads the files git names, tracked and not', () => {
    const err = [
      'error: Your local changes to the following files would be overwritten by checkout:',
      '\ta.txt',
      '\tsrc/b c.ts',
      'Please commit your changes or stash them before you switch branches.',
      'error: The following untracked working tree files would be overwritten by checkout:',
      '\tnew.txt',
      'Aborting',
    ].join('\n')
    expect(inTheWay(err)).toEqual(['a.txt', 'src/b c.ts', 'new.txt'])
  })
})
