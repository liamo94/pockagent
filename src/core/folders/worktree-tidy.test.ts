import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Chat, ChatWorktree } from '@shared/types'
import { UNDO_GRACE_MS, WorktreeTidy, type TidyDeps } from './worktree-tidy'
import { Worktrees } from './worktrees'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd, stdio: 'pipe' })
    .toString()
    .trim()

/** A repo pushed to a bare origin, and a Worktrees in a data folder of its own. */
function place() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'tidy-')))
  made.push(dir)
  const origin = join(dir, 'origin.git')
  const repo = join(dir, 'repo')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin])
  execFileSync('mkdir', [repo])
  git(repo, 'init', '-q', '-b', 'main')
  writeFileSync(join(repo, 'a.txt'), 'one\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-qm', 'First')
  git(repo, 'remote', 'add', 'origin', origin)
  git(repo, 'push', '-q', '-u', 'origin', 'main')
  git(repo, 'remote', 'set-head', 'origin', 'main')
  return { repo, worktrees: new Worktrees(join(dir, 'data', 'worktrees')) }
}

const NOW = 10_000_000

function chatWith(worktree: ChatWorktree, archivedAt: number | null = NOW - UNDO_GRACE_MS - 1): Chat {
  return { id: 'abcdef12-0000', title: 'Fix it', folder: worktree.repo, worktree, archivedAt } as unknown as Chat
}

/** A tidy over `chats`, saving to them in place, as the store would. */
function tidyOf(worktrees: Worktrees, chats: Chat[], deps: Partial<TidyDeps> = {}) {
  const saved: ChatWorktree[] = []
  const tidy = new WorktreeTidy({
    worktrees,
    listChats: async () => chats,
    worktreeTops: async () => chats.flatMap((c) => (c.worktree && c.worktree !== 'new' ? [c.worktree.top] : [])),
    saveWorktree: async (id, tree) => {
      saved.push(tree)
      const chat = chats.find((c) => c.id === id)!
      chat.worktree = tree
    },
    pullRequests: async () => null,
    busy: () => false,
    enabled: () => true,
    now: () => NOW,
    ...deps,
  })
  return { tidy, saved }
}

const branches = (repo: string) => git(repo, 'branch', '--format=%(refname:short)').split('\n')

describe('tidying a done chat’s worktree', () => {
  it('removes one never used, branch and all, once Undo has gone', async () => {
    const { repo, worktrees } = place()
    const tree = await worktrees.create(repo, 'abcdef12-0000')
    const chat = chatWith(tree)
    const { tidy } = tidyOf(worktrees, [chat])
    await tidy.run()
    expect(existsSync(tree.top)).toBe(false)
    expect(branches(repo)).toEqual(['main'])
    expect(chat.worktree).toMatchObject({ top: tree.top, removedAt: NOW, branchDeleted: true })
  })

  it('leaves one alone while Undo can still bring the chat back, or while it replies, or when off', async () => {
    const { repo, worktrees } = place()
    const tree = await worktrees.create(repo, 'abcdef12-0000')
    await tidyOf(worktrees, [chatWith(tree, NOW - 1_000)]).tidy.run()
    await tidyOf(worktrees, [chatWith(tree)], { busy: () => true }).tidy.run()
    await tidyOf(worktrees, [chatWith(tree)], { enabled: () => false }).tidy.run()
    await tidyOf(worktrees, [chatWith(tree, null)]).tidy.run()
    expect(existsSync(tree.top)).toBe(true)
  })

  it('keeps one with changes, saying why, and lets Remove take it', async () => {
    const { repo, worktrees } = place()
    const tree = await worktrees.create(repo, 'abcdef12-0000')
    writeFileSync(join(tree.top, 'a.txt'), 'changed\n')
    const chat = chatWith(tree)
    await tidyOf(worktrees, [chat]).tidy.run()
    expect(existsSync(tree.top)).toBe(true)
    expect(chat.worktree).toMatchObject({ kept: [{ kind: 'changes', files: 1 }] })
    expect((chat.worktree as ChatWorktree).removedAt).toBeUndefined()
  })

  it('removes a pushed one but keeps its branch, and makes it again from there', async () => {
    const { repo, worktrees } = place()
    const tree = await worktrees.create(repo, 'abcdef12-0000')
    writeFileSync(join(tree.top, 'a.txt'), 'two\n')
    git(tree.top, 'commit', '-qam', 'Two')
    git(tree.top, 'push', '-q', 'origin', tree.branch)
    const chat = chatWith(tree)
    await tidyOf(worktrees, [chat]).tidy.run()
    expect(existsSync(tree.top)).toBe(false)
    expect(branches(repo)).toContain(tree.branch)
    const back = await worktrees.ensure(chat, async () => {})
    expect(back).toEqual({ path: tree.path, top: tree.top, branch: tree.branch, repo })
    expect(readFileSync(join(tree.top, 'a.txt'), 'utf8')).toBe('two\n')
  })

  it('makes one whose branch merged and went again from the default branch, not the folder’s', async () => {
    const { repo, worktrees } = place()
    const tree = await worktrees.create(repo, 'abcdef12-0000')
    const chat = chatWith(tree)
    await tidyOf(worktrees, [chat]).tidy.run()
    // Meanwhile main moved on, on GitHub, and the folder is on a branch of its own.
    git(repo, 'switch', '-q', '-c', 'elsewhere')
    writeFileSync(join(repo, 'a.txt'), 'elsewhere\n')
    git(repo, 'commit', '-qam', 'Elsewhere')
    const back = await worktrees.ensure(chat, async () => {})
    expect(back?.branch).toBe(tree.branch)
    expect(readFileSync(join(tree.top, 'a.txt'), 'utf8')).toBe('one\n')
    // No upstream: a push mustn't go to main.
    expect(() => git(tree.top, 'rev-parse', '--abbrev-ref', '@{upstream}')).toThrow()
  })

  it('makes one again whose folder was deleted by hand', async () => {
    const { repo, worktrees } = place()
    const tree = await worktrees.create(repo, 'abcdef12-0000')
    rmSync(tree.top, { recursive: true, force: true })
    const chat = chatWith(tree, null)
    expect(await worktrees.ensure(chat, async () => {})).toMatchObject({ top: tree.top })
    expect(existsSync(join(tree.top, 'a.txt'))).toBe(true)
  })
})

describe('the purge’s leftovers', () => {
  it('removes a worktree no chat has when nothing is lost, and leaves one with changes', async () => {
    const { repo, worktrees } = place()
    const clean = await worktrees.create(repo, 'aaaaaaaa-0000')
    const changed = await worktrees.create(repo, 'bbbbbbbb-0000')
    const kept = await worktrees.create(repo, 'cccccccc-0000')
    writeFileSync(join(changed.top, 'new.txt'), 'x')
    const { tidy } = tidyOf(worktrees, [chatWith(kept, null)])
    expect(await tidy.sweep()).toBe(1)
    expect(existsSync(clean.top)).toBe(false)
    expect(branches(repo)).not.toContain(clean.branch)
    expect(existsSync(changed.top)).toBe(true)
    expect(existsSync(kept.top)).toBe(true)
  })
})
