import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanUpList } from '@shared/worktree-list'
import {
  cleanUpMerged,
  listWorktrees,
  makerOf,
  parseWorktreeList,
  pruneWorktrees,
  removeWorktreeAt,
  type ListDeps,
} from './worktree-list'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd, stdio: 'pipe' })
    .toString()
    .trim()

/**
 * A repo with four worktrees: pockagent's never used (merged), pockagent's with a change, Claude
 * Code's never used, and one of yours with a commit nowhere else.
 */
function place() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'wt-list-')))
  made.push(dir)
  const repo = join(dir, 'repo')
  const own = join(dir, 'data', 'worktrees')
  mkdirSync(repo)
  mkdirSync(own, { recursive: true })
  git(repo, 'init', '-q', '-b', 'main')
  writeFileSync(join(repo, 'a.txt'), 'one\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-qm', 'First')
  const at = {
    clean: join(own, 'repo-aaaaaaaa'),
    changed: join(own, 'repo-bbbbbbbb'),
    claude: join(repo, '.claude', 'worktrees', 'fix'),
    yours: join(dir, 'yours'),
  }
  git(repo, 'worktree', 'add', '-q', '-b', 'pockagent/aaaaaaaa', at.clean)
  git(repo, 'worktree', 'add', '-q', '-b', 'pockagent/bbbbbbbb', at.changed)
  git(repo, 'worktree', 'add', '-q', '-b', 'claude/fix', at.claude)
  git(repo, 'worktree', 'add', '-q', '-b', 'mine', at.yours)
  writeFileSync(join(at.changed, 'new.txt'), 'x')
  writeFileSync(join(at.yours, 'a.txt'), 'mine\n')
  git(at.yours, 'commit', '-qam', 'Mine')
  // Claude Code's was made, and last touched, two hours ago.
  const old = new Date(Date.now() - 2 * 60 * 60_000)
  for (const name of ['a.txt', '.git', '']) utimesSync(join(at.claude, name), old, old)
  const deps: ListDeps = { ownDir: own, home: dir, chatOf: (top) => (top === at.clean ? 'chat-1' : null) }
  return { repo, at, deps }
}

describe('every worktree of a repo', () => {
  it('reads git’s list, and who made each from where it is', () => {
    expect(
      parseWorktreeList(
        'worktree /r\nHEAD abc\nbranch refs/heads/main\n\nworktree /w\nHEAD def\ndetached\nprunable gitdir file points to non-existent location\n',
      ),
    ).toEqual([
      { path: '/r', head: 'abc', branch: 'main', prunable: false },
      { path: '/w', head: 'def', branch: null, prunable: true },
    ])
    expect(makerOf('/d/worktrees/repo-1', '/d/worktrees', '/h')).toBe('pockagent')
    expect(makerOf('/h/.t3/worktrees/app/x', '/d/worktrees', '/h')).toBe('t3')
    expect(makerOf('/h/.codex/worktrees/1/app', '/d/worktrees', '/h')).toBe('codex')
    expect(makerOf('/r/.claude/worktrees/x', '/d/worktrees', '/h')).toBe('claude-code')
    expect(makerOf('/elsewhere', '/d/worktrees', '/h')).toBe('other')
  })

  it('lists them with their state, the project first', async () => {
    const { repo, at, deps } = place()
    const list = (await listWorktrees(join(at.clean), deps))!
    expect(list.map((e) => [e.path, e.maker, e.branch])).toEqual([
      [repo, 'other', 'main'],
      [at.clean, 'pockagent', 'pockagent/aaaaaaaa'],
      [at.changed, 'pockagent', 'pockagent/bbbbbbbb'],
      [at.claude, 'claude-code', 'claude/fix'],
      [at.yours, 'other', 'mine'],
    ])
    const [main, clean, changed, claude, yours] = list
    expect(main).toMatchObject({ main: true, settled: null })
    expect(clean).toMatchObject({ chatId: 'chat-1', ahead: 0, behind: 0, settled: { merged: 'in-base', removable: true } })
    expect(changed!.settled).toMatchObject({ removable: false, kept: [{ kind: 'changes', files: 1 }] })
    expect(claude).toMatchObject({ busy: false, settled: { merged: 'in-base' } })
    expect(yours).toMatchObject({ ahead: 1, settled: { merged: null, kept: [{ kind: 'commits', commits: 1 }] } })
    expect(clean!.commit).toMatchObject({ subject: 'First' })
  })

  it('cleans up only pockagent’s merged ones unless asked, least sure first', async () => {
    const { at, deps } = place()
    const list = (await listWorktrees(at.clean, deps))!
    expect(cleanUpList(list, false).map((e) => e.path)).toEqual([at.clean])
    expect(cleanUpList(list, true).map((e) => e.path)).toEqual([at.claude, at.clean])
  })

  it('removes one only when nothing is only there, never the project, and anyway when asked', async () => {
    const { repo, at, deps } = place()
    await expect(removeWorktreeAt(repo, repo, deps)).rejects.toThrow('own checkout')
    await expect(removeWorktreeAt(repo, at.changed, deps)).rejects.toThrow('1 changed file')
    expect(await removeWorktreeAt(repo, at.clean, deps)).toEqual({
      path: at.clean,
      branch: 'pockagent/aaaaaaaa',
      branchDeleted: true,
    })
    expect(existsSync(at.clean)).toBe(false)
    await removeWorktreeAt(repo, at.changed, deps, true)
    expect(existsSync(at.changed)).toBe(false)
    expect(git(repo, 'branch', '--list', 'pockagent/bbbbbbbb')).toContain('pockagent/bbbbbbbb')
  })

  it('looks again just before cleaning up, and skips one that changed since', async () => {
    const { repo, at, deps } = place()
    writeFileSync(join(at.claude, 'late.txt'), 'x')
    const done = await cleanUpMerged(repo, [at.clean, at.claude], deps)
    expect(done.removed.map((r) => r.path)).toEqual([at.clean])
    expect(done.skipped).toEqual([at.claude])
  })

  it('leaves one a chat is replying in or linked to, in Remove and in Clean up', async () => {
    const { repo, at, deps } = place()
    const using = { ...deps, usedBy: (top: string) => (top === at.clean ? '“Fix it” works in it' : null) }
    const list = (await listWorktrees(repo, using))!
    expect(cleanUpList(list, true).map((e) => e.path)).toEqual([at.claude])
    await expect(removeWorktreeAt(repo, at.clean, using)).rejects.toThrow('“Fix it” works in it, so it stays.')
    await expect(removeWorktreeAt(repo, at.clean, using, true, '')).rejects.toThrow('works in it')
    expect((await cleanUpMerged(repo, [at.clean], using)).skipped).toEqual([at.clean])
    expect(existsSync(at.clean)).toBe(true)
  })

  it('removes anyway only what it said would go', async () => {
    const { repo, at, deps } = place()
    // Shown with one new file; a second came since.
    writeFileSync(join(at.changed, 'later.txt'), 'x')
    await expect(removeWorktreeAt(repo, at.changed, deps, true, '1 changed file')).rejects.toThrow(
      'It changed since: 2 changed files',
    )
    expect(existsSync(at.changed)).toBe(true)
    await removeWorktreeAt(repo, at.changed, deps, true, '2 changed files')
    expect(existsSync(at.changed)).toBe(false)
  })

  it('judges a chat’s worktree from when it was ready, as tidying does', async () => {
    const { repo, at, deps } = place()
    // Its setup copied in an ignored file after git made the worktree.
    writeFileSync(join(repo, '.git', 'info', 'exclude'), '.env\n')
    writeFileSync(join(at.clean, '.env'), 'TOKEN=1\n')
    const ignoredKept = (await listWorktrees(repo, deps))!.find((e) => e.path === at.clean)!
    expect(ignoredKept.settled?.removable).toBe(false)
    const readyAt = Date.now() + 1_000
    const ready = {
      ...deps,
      chatTree: (top: string) => (top === at.clean ? { readyAt, branch: 'pockagent/aaaaaaaa' } : null),
    }
    const clean = (await listWorktrees(repo, ready))!.find((e) => e.path === at.clean)!
    expect(clean.settled).toMatchObject({ removable: true, kept: [] })
  })

  it('judges and removes a chat’s own branch, as tidying does, when an agent switched to another', async () => {
    const { repo, at, deps } = place()
    git(at.clean, 'switch', '-qc', 'side')
    const chats = { ...deps, chatTree: (top: string) => (top === at.clean ? { branch: 'pockagent/aaaaaaaa' } : null) }
    const entry = (await listWorktrees(repo, chats))!.find((e) => e.path === at.clean)!
    expect(entry).toMatchObject({ branch: 'side', branchJudged: 'pockagent/aaaaaaaa' })
    expect(entry.settled).toMatchObject({ removable: true, branchDeletable: true })
    const done = await removeWorktreeAt(repo, at.clean, chats)
    expect(done).toMatchObject({ branch: 'pockagent/aaaaaaaa', branchDeleted: true })
    // The chat's merged branch went; the one the agent made stays, with whatever is on it.
    expect(git(repo, 'branch', '--list', 'pockagent/aaaaaaaa')).toBe('')
    expect(git(repo, 'branch', '--list', 'side')).toContain('side')
  })

  it('forgets worktrees whose folders were deleted by hand', async () => {
    const { repo, at } = place()
    rmSync(at.yours, { recursive: true, force: true })
    expect(await pruneWorktrees(repo)).toBe(1)
    expect(git(repo, 'worktree', 'list')).not.toContain(at.yours)
  })
})
