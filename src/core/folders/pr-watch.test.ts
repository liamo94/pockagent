import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GhAnswer } from '@shared/settled'
import type { Chat, ChatWorktree, WorktreePullRequest } from '@shared/types'
import type { BranchPullRequest } from './github'
import { PullRequestWatch } from './pr-watch'
import { Worktrees } from './worktrees'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd, stdio: 'pipe' })
    .toString()
    .trim()

/** A chat with a worktree of its own and one commit on its branch, whose tip is `tip`. */
async function place() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'pr-watch-')))
  made.push(dir)
  const repo = join(dir, 'repo')
  execFileSync('mkdir', [repo])
  git(repo, 'init', '-q', '-b', 'main')
  writeFileSync(join(repo, 'a.txt'), 'one\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-qm', 'First')
  const tree = await new Worktrees(join(dir, 'worktrees')).create(repo, 'abcdef12-0000')
  writeFileSync(join(tree.top, 'a.txt'), 'two\n')
  git(tree.top, 'commit', '-qam', 'Two')
  const tip = git(tree.top, 'rev-parse', 'HEAD')
  const chat = { id: 'abcdef12-0000', worktree: tree, archivedAt: null, deletedAt: null } as unknown as Chat
  return { chat, tree, tip }
}

const pr = (state: BranchPullRequest['state'], head: string, number = 518): BranchPullRequest => ({
  number,
  state,
  head,
  url: `https://github.com/me/app/pull/${number}`,
})

function watchOf(chat: Chat, answer: () => GhAnswer<BranchPullRequest[]> | null, now = () => 0) {
  const saved: WorktreePullRequest[] = []
  const problem = vi.fn()
  const watch = new PullRequestWatch({
    listChats: async () => [chat],
    savePr: async (_id, _top, next) => {
      saved.push(next)
      chat.worktree = { ...(chat.worktree as ChatWorktree), pr: next }
    },
    pullRequests: async () => answer(),
    problem,
    now,
  })
  return { watch, saved, problem }
}

describe('merged, so mark it done?', () => {
  it('keeps an open pull request, then says merged once its tip is in the merge', async () => {
    const { chat, tip } = await place()
    let prs = [pr('OPEN', tip)]
    const { watch, saved } = watchOf(chat, () => ({ ok: true, value: prs }))
    await watch.run()
    expect(saved.at(-1)).toEqual({
      number: 518,
      url: 'https://github.com/me/app/pull/518',
      state: 'OPEN',
      merged: false,
    })
    prs = [pr('MERGED', tip)]
    await watch.tick()
    expect(saved.at(-1)).toMatchObject({ state: 'MERGED', merged: true })
  })

  it('doesn’t call it merged when a commit came after the merge, or when it was closed', async () => {
    const { chat, tree, tip } = await place()
    writeFileSync(join(tree.top, 'a.txt'), 'three\n')
    git(tree.top, 'commit', '-qam', 'Three')
    const { watch, saved } = watchOf(chat, () => ({ ok: true, value: [pr('MERGED', tip)] }))
    await watch.run()
    expect(saved.at(-1)).toMatchObject({ state: 'MERGED', merged: false })
    const closed = watchOf(chat, () => ({ ok: true, value: [pr('CLOSED', tip, 519)] }))
    await closed.watch.run()
    expect(closed.saved.at(-1)).toMatchObject({ number: 519, state: 'CLOSED', merged: false })
  })

  it('keeps Not now for the same pull request', async () => {
    const { chat, tree, tip } = await place()
    chat.worktree = { ...tree, pr: { number: 518, url: '', state: 'OPEN', merged: false, notNow: true } }
    const { watch, saved } = watchOf(chat, () => ({ ok: true, value: [pr('MERGED', tip)] }))
    await watch.run()
    expect(saved.at(-1)).toMatchObject({ merged: true, notNow: true })
  })

  it('keeps asking after the worktree was removed while its branch is there, not once that went', async () => {
    const { chat, tree, tip } = await place()
    git(tree.repo, 'worktree', 'remove', tree.top)
    chat.worktree = { ...tree, removedAt: 1 }
    const { watch, saved } = watchOf(chat, () => ({ ok: true, value: [pr('MERGED', tip)] }))
    await watch.run()
    expect(saved.at(-1)).toMatchObject({ number: 518, merged: true })
    // Merged on GitHub with a commit after it on the branch: not merged, as before.
    git(tree.repo, 'branch', '-f', tree.branch, git(tree.repo, 'commit-tree', '-p', tip, '-m', 'Late', `${tip}^{tree}`))
    await watch.run()
    expect(saved.at(-1)).toMatchObject({ number: 518, merged: false })
    const asked = vi.fn(() => ({ ok: true as const, value: [pr('MERGED', tip)] }))
    chat.worktree = { ...tree, removedAt: 1, branchDeleted: true }
    await watchOf(chat, asked).watch.run()
    expect(asked).not.toHaveBeenCalled()
  })

  it('doesn’t ask about a removed worktree whose branch was deleted outside pockagent', async () => {
    const { chat, tree } = await place()
    git(tree.repo, 'worktree', 'remove', '--force', tree.top)
    git(tree.repo, 'branch', '-D', tree.branch)
    chat.worktree = { ...tree, removedAt: 1 }
    const asked = vi.fn(() => ({ ok: true as const, value: [] }))
    await watchOf(chat, asked).watch.run()
    expect(asked).not.toHaveBeenCalled()
  })

  it('still asks about the other chats when asking about one fails', async () => {
    const first = await place()
    const second = await place()
    const saved: string[] = []
    const watch = new PullRequestWatch({
      listChats: async () => [first.chat, second.chat],
      savePr: async (id) => void saved.push(id),
      pullRequests: async (tree) => {
        if (tree.top === first.tree.top) throw new Error('its folder went')
        return { ok: true, value: [pr('OPEN', second.tip)] }
      },
      problem: vi.fn(),
      now: () => 0,
    })
    await watch.run()
    expect(saved).toEqual([second.chat.id])
  })

  it('says once that gh is signed out, and asks nothing of done chats', async () => {
    const { chat } = await place()
    let now = 0
    const signedOut = () => ({ ok: false as const, problem: 'signed-out' as const, message: 'gh auth login' })
    const { watch, problem } = watchOf(chat, signedOut, () => (now += 120_000))
    await watch.run()
    await watch.shown()
    expect(problem).toHaveBeenCalledTimes(1)
    const done = { ...chat, archivedAt: 1 } as Chat
    const asked = vi.fn(() => null)
    await watchOf(done, asked).watch.run()
    expect(asked).not.toHaveBeenCalled()
  })

  it('doesn’t ask every few minutes when nothing is open, and not twice within a minute of showing', async () => {
    const { chat } = await place()
    const asked = vi.fn(() => ({ ok: true as const, value: [] }))
    let now = 0
    const { watch } = watchOf(chat, asked, () => now)
    await watch.tick()
    expect(asked).not.toHaveBeenCalled()
    await watch.shown()
    now = 30_000
    await watch.shown()
    expect(asked).toHaveBeenCalledTimes(1)
  })
})
