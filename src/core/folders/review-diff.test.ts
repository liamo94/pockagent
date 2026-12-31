import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { branchDiff, cut, MAX_DIFF, reviewTarget, shortRef } from './review-diff'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function repo(): { dir: string; git: (...args: string[]) => string } {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'review-diff-')))
  made.push(dir)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' })
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'Test')
  writeFileSync(join(dir, 'a.txt'), 'one\n')
  git('add', '.')
  git('commit', '-qm', 'First')
  return { dir, git }
}

describe('what a review looks at', () => {
  it('reviews the changes not committed yet, new files too, before the branch', async () => {
    const { dir, git } = repo()
    git('switch', '-qc', 'fix')
    writeFileSync(join(dir, 'b.txt'), 'new\n')
    expect(await reviewTarget(dir)).toEqual({ type: 'uncommitted' })
  })

  it('otherwise the branch’s commits since it left the default branch, or its pull request’s base', async () => {
    const { dir, git } = repo()
    git('switch', '-qc', 'base')
    git('switch', '-qc', 'fix')
    writeFileSync(join(dir, 'a.txt'), 'two\n')
    git('commit', '-qam', 'Two')
    expect(await reviewTarget(dir)).toEqual({ type: 'branch', branch: 'fix', base: 'main' })
    expect(await reviewTarget(dir, 'base')).toEqual({ type: 'branch', branch: 'fix', base: 'base' })
    expect(await branchDiff(dir, 'main')).toContain('+two')
  })

  it('finds nothing on the default branch with nothing changed, or outside git', async () => {
    const { dir } = repo()
    expect(await reviewTarget(dir)).toBeNull()
    expect(await reviewTarget(tmpdir())).toBeNull()
  })

  it('cuts a long diff, saying how much more there was', () => {
    const long = 'x'.repeat(MAX_DIFF + 10)
    expect(cut(long)).toContain('goes on for 10 more characters')
    expect(cut('short')).toBe('short')
    expect(shortRef('refs/remotes/origin/main')).toBe('origin/main')
    expect(shortRef('refs/heads/main')).toBe('main')
  })
})
