import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { KEPT_DAYS, Snapshots, type Turn } from './snapshot'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})
const scratch = (name: string): string => {
  const dir = mkdtempSync(join(tmpdir(), `snap-${name}-`))
  made.push(dir)
  return dir
}
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd }).toString()

/** A repo with one committed file, a.txt. */
function repo(): string {
  const dir = scratch('repo')
  git(dir, 'init', '-q')
  writeFileSync(join(dir, 'a.txt'), 'one\n')
  writeFileSync(join(dir, '.gitignore'), 'ignored/\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-qm', 'start')
  return dir
}

describe('snapshots of a folder Claude Code works in (9.16)', () => {
  it('in a git repo, sees every change, leaves your index alone, and undoes the turn', async () => {
    const dir = repo()
    const snapshots = new Snapshots({ dir: scratch('data') })
    writeFileSync(join(dir, 'a.txt'), 'yours\n') // a change of yours before the turn, not staged
    const before = await snapshots.take(dir, 'm1')
    expect(before.kind).toBe('git')
    writeFileSync(join(dir, 'a.txt'), 'two\n')
    writeFileSync(join(dir, 'b.txt'), 'new\n') // as a command would, not through an edit tool
    const { snapshot, files } = await snapshots.finish(before, 'm1')
    expect(files).toEqual([
      { path: 'a.txt', status: 'modified', added: 1, removed: 1 },
      { path: 'b.txt', status: 'added', added: 1, removed: 0 },
    ])
    expect(await snapshots.diff(snapshot, 'a.txt')).toContain('-yours\n+two')
    // Your index and branch are as they were: a.txt modified, b.txt untracked, nothing staged.
    expect(git(dir, 'status', '--porcelain')).toBe(' M a.txt\n?? b.txt\n')
    expect(git(dir, 'log', '--oneline').trim().split('\n')).toHaveLength(1)
    const turn: Turn = { id: 'm1', snapshot, files }
    expect(await snapshots.undo(turn, [])).toEqual({ restore: ['a.txt', 'b.txt'], yours: [], later: [] })
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('yours\n')
    expect(existsSync(join(dir, 'b.txt'))).toBe(false)
  })

  it('sees a same-size edit made in the second git last recorded the file', async () => {
    const dir = repo()
    // Git's entry for a.txt says 4 bytes at second `at`, and the index was written that second too.
    const at = Math.floor(Date.now() / 1000) - 100
    utimesSync(join(dir, 'a.txt'), at, at + 0.1)
    git(dir, 'update-index', '--refresh')
    utimesSync(join(dir, '.git', 'index'), at, at + 0.5)
    const snapshots = new Snapshots({ dir: scratch('data') })
    const before = await snapshots.take(dir, 'm1')
    writeFileSync(join(dir, 'a.txt'), 'two\n')
    utimesSync(join(dir, 'a.txt'), at, at + 0.7)
    const { files } = await snapshots.finish(before, 'm1')
    expect(files).toEqual([{ path: 'a.txt', status: 'modified', added: 1, removed: 1 }])
  })

  it('undoes later turns’ changes to the same files too, and leaves alone a file you changed since', async () => {
    const dir = repo()
    const snapshots = new Snapshots({ dir: scratch('data') })
    const turnOf = async (id: string, change: () => void): Promise<Turn> => {
      const before = await snapshots.take(dir, id)
      change()
      return { id, ...(await snapshots.finish(before, id)) }
    }
    const first = await turnOf('m1', () => {
      writeFileSync(join(dir, 'a.txt'), 'two\n')
      writeFileSync(join(dir, 'c.txt'), 'c\n')
    })
    const second = await turnOf('m2', () => writeFileSync(join(dir, 'a.txt'), 'three\n'))
    writeFileSync(join(dir, 'c.txt'), 'mine\n') // you, after the turns
    expect(await snapshots.plan(first, [second])).toEqual({
      restore: ['a.txt'],
      yours: ['c.txt'],
      later: [{ id: 'm2', files: ['a.txt'] }],
    })
    await snapshots.undo(first, [second])
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('one\n')
    expect(readFileSync(join(dir, 'c.txt'), 'utf8')).toBe('mine\n')
  })

  it('outside git, copies each file before its edit tools touch it', async () => {
    const dir = scratch('plain')
    writeFileSync(join(dir, 'a.txt'), 'one\n')
    const snapshots = new Snapshots({ dir: scratch('data') })
    const before = await snapshots.take(dir, 'm1')
    expect(before.kind).toBe('copies')
    await snapshots.beforeEdit(before, join(dir, 'a.txt'))
    writeFileSync(join(dir, 'a.txt'), 'two\n')
    await snapshots.beforeEdit(before, join(dir, 'new.txt'))
    writeFileSync(join(dir, 'new.txt'), 'n\n')
    // A second edit of the same file keeps the first copy.
    await snapshots.beforeEdit(before, join(dir, 'a.txt'))
    writeFileSync(join(dir, 'a.txt'), 'three\n')
    const { snapshot, files } = await snapshots.finish(before, 'm1')
    expect(files).toEqual([
      { path: 'a.txt', status: 'modified', added: 1, removed: 1 },
      { path: 'new.txt', status: 'added', added: 1, removed: 0 },
    ])
    expect(await snapshots.diff(snapshot, 'a.txt')).toContain('-one\n+three')
    await snapshots.undo({ id: 'm1', snapshot, files }, [])
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('one\n')
    expect(existsSync(join(dir, 'new.txt'))).toBe(false)
  })

  it('puts back links as links and scripts as runnable, takes names as they are, and skips submodules', async () => {
    const dir = repo()
    writeFileSync(join(dir, 'run.sh'), 'echo hi\n')
    chmodSync(join(dir, 'run.sh'), 0o755)
    symlinkSync('a.txt', join(dir, 'link'))
    writeFileSync(join(dir, 'café.txt'), 'é\n')
    // A submodule: another repo, inside this one.
    const inner = repo()
    git(dir, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', inner, 'sub')
    git(dir, 'add', '.')
    git(dir, 'commit', '-qm', 'more')
    const snapshots = new Snapshots({ dir: scratch('data') })
    const before = await snapshots.take(dir, 'm1')
    rmSync(join(dir, 'run.sh'))
    rmSync(join(dir, 'link'))
    writeFileSync(join(dir, 'link'), 'not a link\n')
    writeFileSync(join(dir, 'café.txt'), 'e\n')
    writeFileSync(join(dir, 'sub', 'a.txt'), 'changed in the submodule\n')
    git(join(dir, 'sub'), 'commit', '-qam', 'inner change')
    const { snapshot, files } = await snapshots.finish(before, 'm1')
    expect(files.map((f) => f.path).toSorted()).toEqual(['café.txt', 'link', 'run.sh'])
    await snapshots.undo({ id: 'm1', snapshot, files }, [])
    expect(lstatSync(join(dir, 'link')).isSymbolicLink()).toBe(true)
    expect(statSync(join(dir, 'run.sh')).mode & 0o111).not.toBe(0)
    expect(readFileSync(join(dir, 'café.txt'), 'utf8')).toBe('é\n')
  })

  it('clears snapshots older than it keeps, and says so when one of those is undone', async () => {
    const dir = repo()
    let now = Date.now()
    const snapshots = new Snapshots({ dir: scratch('data'), now: () => now })
    const before = await snapshots.take(dir, 'm1')
    writeFileSync(join(dir, 'a.txt'), 'two\n')
    const turn = { id: 'm1', ...(await snapshots.finish(before, 'm1')) }
    now += (KEPT_DAYS + 1) * 24 * 60 * 60 * 1000
    await snapshots.take(dir, 'm2')
    expect(git(dir, 'for-each-ref', '--format=%(refname)', 'refs/pockagent/').trim()).toBe('refs/pockagent/m2-before')
    git(dir, 'gc', '-q', '--prune=now')
    await expect(snapshots.plan(turn, [])).rejects.toThrow('cleared')
  })
})
