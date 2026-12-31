import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { askGitHubForDefaultBranches } from './default-branch'
import { commitFiles, moveToBranch, pushBranch, repoState, splitMessage } from './git-actions'

const made: string[] = []
afterEach(() => {
  askGitHubForDefaultBranches(null)
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const temp = (name: string): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), `git-actions-${name}-`)))
  made.push(dir)
  return dir
}
const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' })

/** A repo with one commit on main, and a bare remote it was cloned from. */
function repo(): string {
  const origin = temp('origin')
  git(origin, 'init', '-q', '--bare', '-b', 'main')
  const dir = temp('repo')
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.email', 't@example.com')
  git(dir, 'config', 'user.name', 'T')
  writeFileSync(join(dir, 'a.txt'), 'one')
  git(dir, 'add', '.')
  git(dir, 'commit', '-qm', 'First')
  git(dir, 'remote', 'add', 'origin', origin)
  git(dir, 'push', '-q', '-u', 'origin', 'main')
  return dir
}

describe('committing and pushing a reply’s changes', () => {
  it('commits only the reply’s files, leaving yours alone', async () => {
    const dir = repo()
    writeFileSync(join(dir, 'a.txt'), 'two')
    writeFileSync(join(dir, 'b.txt'), 'new')
    writeFileSync(join(dir, 'mine.txt'), 'yours')
    expect((await repoState(dir, ['a.txt', 'b.txt'])).uncommitted.sort()).toEqual(['a.txt', 'b.txt'])
    const sha = await commitFiles(dir, ['a.txt', 'b.txt'], 'Change a, add b\n\nWhy it changed.')
    expect(sha).toMatch(/^[0-9a-f]{7,}$/)
    expect(git(dir, 'show', '--name-only', '--format=%s', 'HEAD').trim().split('\n')).toEqual([
      'Change a, add b',
      '',
      'a.txt',
      'b.txt',
    ])
    expect(git(dir, 'status', '--porcelain').trim()).toBe('?? mine.txt')
    expect(await repoState(dir)).toMatchObject({ branch: 'main', remote: 'origin', ahead: 1 })
  })

  it('commits a file whose name has a space, in a new folder', async () => {
    const dir = repo()
    execFileSync('mkdir', ['-p', join(dir, 'docs', 'new')])
    writeFileSync(join(dir, 'docs', 'new', 'my notes.md'), 'hi')
    const files = ['docs/new/my notes.md']
    expect((await repoState(dir, files)).uncommitted).toEqual(files)
    await commitFiles(dir, (await repoState(dir, files)).uncommitted, 'Notes')
    expect(git(dir, 'status', '--porcelain').trim()).toBe('')
  })

  it('pushes a new branch, setting its upstream', async () => {
    const dir = repo()
    git(dir, 'switch', '-q', '-c', 'pockagent/abc')
    writeFileSync(join(dir, 'a.txt'), 'two')
    await commitFiles(dir, ['a.txt'], 'Two')
    expect((await repoState(dir)).ahead).toBeNull()
    expect(await pushBranch(dir)).toEqual({ remote: 'origin', branch: 'pockagent/abc' })
    expect((await repoState(dir)).ahead).toBe(0)
  })

  it('never pushes main itself, and moves its new commits to a branch for a pull request', async () => {
    const dir = repo()
    writeFileSync(join(dir, 'a.txt'), 'two')
    writeFileSync(join(dir, 'mine.txt'), 'yours')
    await commitFiles(dir, ['a.txt'], 'Two')
    await expect(pushBranch(dir)).rejects.toThrow('doesn’t push main itself')
    git(dir, 'branch', 'pockagent/abc')
    expect(await moveToBranch(dir, await repoState(dir), 'pockagent/abc')).toBe('pockagent/abc-2')
    expect(await repoState(dir)).toMatchObject({ branch: 'pockagent/abc-2', ahead: null })
    expect(git(dir, 'log', '-1', '--format=%s').trim()).toBe('Two')
    // main is back where origin has it, and what you hadn't committed came along.
    expect(git(dir, 'rev-parse', 'main')).toBe(git(dir, 'rev-parse', 'origin/main'))
    expect(git(dir, 'status', '--porcelain').trim()).toBe('?? mine.txt')
  })

  it('refuses an empty message, and splits one into a title and body', async () => {
    const dir = repo()
    await expect(commitFiles(dir, ['a.txt'], '  ')).rejects.toThrow('Write a commit message first.')
    expect(splitMessage('Title\n\nBody line\nMore')).toEqual({ title: 'Title', body: 'Body line\nMore' })
  })

  it('tells files committed as the reply left them from ones thrown away', async () => {
    const dir = repo()
    writeFileSync(join(dir, 'a.txt'), 'two')
    // The reply's snapshot of how it left a.txt, as snapshot.ts takes it.
    git(dir, 'add', 'a.txt')
    const tree = git(dir, 'write-tree').trim()
    const after = git(dir, 'commit-tree', tree, '-p', 'HEAD', '-m', 'after').trim()
    git(dir, 'commit', '-qm', 'The agent’s fix')
    expect(await repoState(dir, ['a.txt'], after)).toMatchObject({ uncommitted: [], committed: true })
    // Thrown away: nothing to commit either, but HEAD doesn't have the reply's change.
    git(dir, 'reset', '-q', '--hard', 'HEAD~1')
    expect(await repoState(dir, ['a.txt'], after)).toMatchObject({ uncommitted: [], committed: false })
    // Without a snapshot it isn't said.
    expect((await repoState(dir, ['a.txt'])).committed).toBeUndefined()
  })

  it('takes the base from GitHub’s default branch, not a guess of main', async () => {
    const dir = repo()
    git(dir, 'switch', '-qc', 'develop')
    git(dir, 'push', '-q', 'origin', 'develop')
    git(dir, 'remote', 'set-url', 'origin', 'git@github.com:me/app.git')
    expect((await repoState(dir)).base).toBe('main')
    askGitHubForDefaultBranches(async () => ({ ok: true, value: 'develop' }))
    expect(await repoState(dir)).toMatchObject({ branch: 'develop', base: 'develop' })
    await expect(pushBranch(dir)).rejects.toThrow('doesn’t push develop')
  })
})
