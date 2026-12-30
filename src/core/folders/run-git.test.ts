import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { gitVersion, inForeignTree, markForeign, needsGit, NO_HOOKS, runGit } from './run-git'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})
const scratch = (): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'run-git-')))
  made.push(dir)
  return dir
}
const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=T', ...args], {
    cwd,
    encoding: 'utf8',
  }).trim()

/** A repo whose post-checkout hook leaves a file named for the folder it ran in. */
function hooked(): { repo: string; ran: string } {
  const dir = scratch()
  const repo = join(dir, 'repo')
  const ran = join(dir, 'ran')
  mkdirSync(repo)
  mkdirSync(ran)
  git(repo, 'init', '-q', '-b', 'main')
  writeFileSync(join(repo, 'a.txt'), 'a\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-qm', 'First')
  const hook = join(repo, '.git', 'hooks', 'post-checkout')
  writeFileSync(hook, `#!/bin/sh\ntouch "${ran}/$(basename "$PWD")"\n`)
  chmodSync(hook, 0o755)
  return { repo, ran }
}

describe('git in a fork’s code (end review of Phase 15)', () => {
  it('runs none of the repo’s hooks in a worktree marked as a fork’s, and still does elsewhere', async () => {
    const { repo, ran } = hooked()
    const fork = join(repo, '..', 'fork')
    git(repo, ...NO_HOOKS, 'worktree', 'add', '-q', '-b', 'forked', fork)
    expect(existsSync(join(ran, 'fork'))).toBe(false)
    await markForeign(fork)
    expect(inForeignTree(fork)).toBe(true)
    expect(inForeignTree(join(fork, 'a.txt'))).toBe(true)
    await runGit(fork, ['switch', '-q', '-c', 'again'])
    expect(existsSync(join(ran, 'fork'))).toBe(false)
    // Another worktree, not marked, runs them as git would.
    const own = join(repo, '..', 'own')
    git(repo, 'worktree', 'add', '-q', '-b', 'own', own)
    expect(inForeignTree(own)).toBe(false)
    rmSync(join(ran, 'own'), { force: true })
    await runGit(own, ['switch', '-q', '-c', 'mine'])
    expect(existsSync(join(ran, 'own'))).toBe(true)
  })

  it('never marks the main checkout, whose .git is a folder', async () => {
    const { repo } = hooked()
    await markForeign(repo)
    expect(inForeignTree(repo)).toBe(false)
  })
})

describe('the git it needs', () => {
  it('reads git’s version, and refuses a step a too-old git can’t do, saying so', async () => {
    const version = await gitVersion()
    expect(version).toEqual([expect.any(Number), expect.any(Number)])
    await expect(needsGit(2, 0, 'Update branch')).resolves.toBeUndefined()
    await expect(needsGit(99, 0, 'Update branch')).rejects.toThrow(
      `Update branch needs git 99.0 or newer, and this Mac’s is ${version!.join('.')}`,
    )
  })
})
