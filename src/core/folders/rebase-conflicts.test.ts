import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { changedOutside, conflictedFiles, markersLeft, stoppedAt, worktreeState } from './rebase-conflicts'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const git = (cwd: string, ...args: string[]): string => {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim()
  } catch (error) {
    return (error as { stdout?: string }).stdout ?? ''
  }
}

function commit(dir: string, file: string, text: string | null, message = `Change ${file}`): void {
  if (text === null) unlinkSync(join(dir, file))
  else writeFileSync(join(dir, file), text)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', message)
}

/** A repo whose `feature` changes a.txt, deletes d.txt and changes n.md, rebased onto a main that conflicts. */
function stopped(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'conflicts-')))
  made.push(dir)
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.email', 't@example.com')
  git(dir, 'config', 'user.name', 'T')
  // As pockagent runs it: no remembered resolutions, whatever your own config, and no gc starting
  // in the background, whose rerere lock fails the next continue.
  git(dir, 'config', 'rerere.enabled', 'false')
  git(dir, 'config', 'gc.auto', '0')
  writeFileSync(join(dir, 'd.txt'), 'kept\n')
  commit(dir, 'a.txt', 'one\n', 'First')
  git(dir, 'switch', '-qc', 'feature')
  commit(dir, 'a.txt', 'feature\n', 'Feature’s a')
  commit(dir, 'd.txt', null, 'Feature deletes d')
  git(dir, 'switch', '-q', 'main')
  commit(dir, 'a.txt', 'main\n', 'Main’s a')
  commit(dir, 'd.txt', 'changed on main\n', 'Main changes d')
  git(dir, 'switch', '-q', 'feature')
  git(dir, '-c', 'core.editor=true', 'rebase', 'main')
  return dir
}

describe('a stopped rebase', () => {
  it('names the files in conflict and where it stopped', async () => {
    const dir = stopped()
    expect(await conflictedFiles(dir)).toEqual([{ path: 'a.txt', kind: 'both-changed', binary: false }])
    const at = await stoppedAt(dir)
    expect(at).toMatchObject({ step: 1, steps: 2, subject: 'Feature’s a', onto: git(dir, 'rev-parse', 'main') })
    expect([at!.origHead, at!.head]).toEqual([git(dir, 'rev-parse', 'feature'), git(dir, 'rev-parse', 'main')])
    // Resolved and carried on: the next commit deletes what main changed.
    writeFileSync(join(dir, 'a.txt'), 'both\n')
    git(dir, 'add', 'a.txt')
    git(dir, '-c', 'core.editor=true', 'rebase', '--continue')
    expect(await conflictedFiles(dir)).toEqual([{ path: 'd.txt', kind: 'deleted-by-branch', binary: false }])
    expect(await stoppedAt(dir)).toMatchObject({ step: 2, subject: 'Feature deletes d' })
  })

  it('finds markers left, as git diff --check does', async () => {
    const dir = stopped()
    expect(await markersLeft(dir, ['a.txt'])).toEqual(['a.txt'])
    writeFileSync(join(dir, 'a.txt'), 'both\n')
    expect(await markersLeft(dir, ['a.txt', 'gone.txt'])).toEqual([])
    writeFileSync(join(dir, 'a.txt'), 'x\n>>>>>>> feature\ny\n')
    expect(await markersLeft(dir, ['a.txt'])).toEqual(['a.txt'])
  })

  it('tells a binary file in conflict', async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'conflicts-')))
    made.push(dir)
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'config', 'user.email', 't@example.com')
    git(dir, 'config', 'user.name', 'T')
    commit(dir, 'logo.png', 'x\0one')
    git(dir, 'switch', '-qc', 'feature')
    commit(dir, 'logo.png', 'x\0feature')
    git(dir, 'switch', '-q', 'main')
    commit(dir, 'logo.png', 'x\0main')
    git(dir, 'switch', '-q', 'feature')
    git(dir, '-c', 'core.editor=true', 'rebase', 'main')
    expect(await conflictedFiles(dir)).toEqual([{ path: 'logo.png', kind: 'both-changed', binary: true }])
    // git diff --check doesn't look inside one: the binary check is what stops it.
    expect(await markersLeft(dir, ['logo.png'])).toEqual([])
  })

  it('names files changed since the stop beyond the ones in conflict, yours left alone', async () => {
    const dir = stopped()
    writeFileSync(join(dir, 'notes.txt'), 'mine, not tracked\n')
    const before = await worktreeState(dir)
    writeFileSync(join(dir, 'a.txt'), 'both\n')
    expect(await changedOutside(dir, ['a.txt'], before)).toEqual([])
    writeFileSync(join(dir, 'new file.txt'), 'extra\n')
    writeFileSync(join(dir, 'd.txt'), 'edited too\n')
    expect((await changedOutside(dir, ['a.txt'], before)).sort()).toEqual(['d.txt', 'new file.txt'])
    // One of yours that was there counts once what it holds changes.
    writeFileSync(join(dir, 'notes.txt'), 'changed\n')
    expect(await changedOutside(dir, ['a.txt'], before)).toContain('notes.txt')
  })

  it('says there’s no rebase when none is under way', async () => {
    const dir = stopped()
    git(dir, 'rebase', '--abort')
    expect(await stoppedAt(dir)).toBeNull()
    expect(await conflictedFiles(dir)).toEqual([])
  })
})
