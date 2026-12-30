import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CheckBucket, PullRequestCheck } from '@shared/github'
import type { GhAnswer } from '@shared/settled'
import type { Chat, ChatWorktree, WorktreePullRequest } from '@shared/types'
import type { BranchPullRequest } from './github'
import { checksAt, PR_PACE_MS, PR_WATCH_EVERY_MS, PullRequestWatch } from './pr-watch'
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

function watchOf(
  chat: Chat,
  answer: () => GhAnswer<BranchPullRequest[]> | null,
  now = () => 0,
  checks: () => GhAnswer<PullRequestCheck[]> | null = () => null,
) {
  const saved: WorktreePullRequest[] = []
  const problem = vi.fn()
  const noticed = vi.fn()
  const watch = new PullRequestWatch({
    listChats: async () => [chat],
    savePr: async (_id, _top, next) => {
      saved.push(next)
      chat.worktree = { ...(chat.worktree as ChatWorktree), pr: next }
    },
    pullRequests: async () => answer(),
    checks: async () => checks(),
    noticed,
    problem,
    now,
  })
  return { watch, saved, problem, noticed }
}

describe('merged, so mark it done?', () => {
  it('keeps an open pull request, then says merged once its tip is in the merge', async () => {
    const { chat, tip } = await place()
    let prs = [pr('OPEN', tip)]
    let now = 0
    const { watch, saved } = watchOf(
      chat,
      () => ({ ok: true, value: prs }),
      () => now,
    )
    await watch.run()
    expect(saved.at(-1)).toEqual({
      number: 518,
      url: 'https://github.com/me/app/pull/518',
      state: 'OPEN',
      merged: false,
    })
    prs = [pr('MERGED', tip)]
    // Nothing running: the next tick within five minutes doesn't ask; the one after does.
    now = 60_000
    await watch.tick()
    expect(saved.at(-1)).toMatchObject({ state: 'OPEN' })
    now = PR_WATCH_EVERY_MS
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
      checks: async () => null,
      noticed: () => {},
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

  it('asks a chat with no pull request every quarter of an hour, showing or not', async () => {
    const { chat } = await place()
    const asked = vi.fn(() => ({ ok: true as const, value: [] }))
    let now = 0
    const { watch } = watchOf(chat, asked, () => now)
    await watch.tick()
    expect(asked).toHaveBeenCalledTimes(1)
    now = 60_000
    await watch.tick()
    now = 2 * 60_000
    await watch.shown()
    expect(asked).toHaveBeenCalledTimes(1)
    now = PR_PACE_MS.none
    await watch.tick()
    expect(asked).toHaveBeenCalledTimes(2)
  })

  it('asks each chat at its own pace: one whose checks run doesn’t make the rest asked (end-of-phase review)', async () => {
    const running = await place()
    const quiet = await place()
    running.chat.worktree = { ...running.tree, pr: { number: 1, url: '', state: 'OPEN', merged: false } }
    quiet.chat = { ...quiet.chat, id: 'quiet' } as Chat
    quiet.chat.worktree = { ...quiet.tree, pr: { number: 2, url: '', state: 'OPEN', merged: false } }
    let now = 0
    const asked: string[] = []
    const watch = new PullRequestWatch({
      listChats: async () => [running.chat, quiet.chat],
      savePr: async () => {},
      pullRequests: async (tree) => {
        asked.push(tree.top)
        const tip = tree.top === running.tree.top ? running.tip : quiet.tip
        return { ok: true, value: [pr('OPEN', tip, tree.top === running.tree.top ? 1 : 2)] }
      },
      checks: async (tree) => ({ ok: true, value: [check(tree.top === running.tree.top ? 'pending' : 'pass')] }),
      noticed: () => {},
      problem: vi.fn(),
      now: () => now,
    })
    await watch.tick()
    expect(asked).toEqual([running.tree.top, quiet.tree.top])
    for (now = 60_000; now < PR_PACE_MS.open - 60_000; now += 60_000) await watch.tick()
    // The running one every minute; the quiet one not until its five minutes are up.
    expect(asked.filter((top) => top === quiet.tree.top)).toHaveLength(1)
    expect(asked.filter((top) => top === running.tree.top).length).toBeGreaterThanOrEqual(3)
    now = PR_PACE_MS.open
    await watch.tick()
    expect(asked.filter((top) => top === quiet.tree.top)).toHaveLength(2)
  })

  it('carries on past a repo that isn’t on GitHub, saying nothing (end-of-phase review)', async () => {
    const elsewhere = await place()
    elsewhere.chat = { ...elsewhere.chat, id: 'gitlab' } as Chat
    const here = await place()
    const saved: string[] = []
    const problem = vi.fn()
    const watch = new PullRequestWatch({
      listChats: async () => [elsewhere.chat, here.chat],
      savePr: async (id) => void saved.push(id),
      checks: async () => null,
      noticed: () => {},
      pullRequests: async (tree) =>
        tree.top === elsewhere.tree.top
          ? { ok: false, problem: 'not-github', message: 'none of the git remotes point to a known GitHub host' }
          : { ok: true, value: [pr('OPEN', here.tip)] },
      problem,
      now: () => 0,
    })
    await watch.tick()
    expect(saved).toEqual([here.chat.id])
    expect(problem).not.toHaveBeenCalled()
  })
})

const check = (bucket: CheckBucket, name = 'Check', required = true): PullRequestCheck => ({
  name,
  workflow: 'CI',
  bucket,
  required,
  link: `https://github.com/me/app/actions/${name}`,
})

describe('its checks (15.5)', () => {
  it('tells the chat once when they pass after running, and once when one that counts fails', async () => {
    const { chat, tip } = await place()
    let checks = [check('pending'), check('fail', 'Extra', false)]
    let now = 0
    const { watch, saved, noticed } = watchOf(
      chat,
      () => ({ ok: true, value: [pr('OPEN', tip)] }),
      () => now,
      () => ({ ok: true, value: checks }),
    )
    await watch.run()
    expect(saved.at(-1)).toMatchObject({ head: tip, checks: 'pending' })
    expect(saved.at(-1)?.checksNotice).toBeUndefined()
    // Running: asked again within the minute's tick, not five minutes later.
    checks = [check('pass'), check('fail', 'Extra', false)]
    now = 60_000
    await watch.tick()
    expect(saved.at(-1)?.checksNotice).toEqual({
      head: tip,
      checks: 'passing',
      failed: [],
      link: 'https://github.com/me/app/pull/518',
    })
    expect(noticed).toHaveBeenCalledTimes(1)
    // Nothing new: no second notice, and nothing saved.
    const count = saved.length
    await watch.run()
    expect(saved).toHaveLength(count)
    expect(noticed).toHaveBeenCalledTimes(1)
  })

  it('says which failed and links the run, and a re-run takes the notice away', async () => {
    const { chat, tip } = await place()
    let checks = [check('fail'), check('fail', 'Lint'), check('pass', 'Extra', false)]
    const { watch, saved, noticed } = watchOf(
      chat,
      () => ({ ok: true, value: [pr('OPEN', tip)] }),
      () => 0,
      () => ({ ok: true, value: checks }),
    )
    await watch.run()
    expect(saved.at(-1)?.checksNotice).toEqual({
      head: tip,
      checks: 'failing',
      failed: ['Check', 'Lint'],
      link: 'https://github.com/me/app/actions/Check',
    })
    expect(noticed).toHaveBeenCalledTimes(1)
    checks = [check('pending'), check('fail', 'Lint')]
    await watch.run()
    expect(saved.at(-1)).toMatchObject({ checks: 'failing' })
    // Only Lint now: a different notice.
    expect(saved.at(-1)?.checksNotice?.failed).toEqual(['Lint'])
    checks = [check('pending'), check('pending', 'Lint')]
    await watch.run()
    expect(saved.at(-1)?.checksNotice).toBeUndefined()
    checks = [check('pass'), check('pass', 'Lint')]
    await watch.run()
    expect(saved.at(-1)?.checksNotice).toMatchObject({ checks: 'passing' })
    expect(noticed).toHaveBeenCalledTimes(3)
  })

  it('doesn’t call a pull request first seen green news, and keeps what it heard when gh doesn’t answer', async () => {
    const { chat, tip } = await place()
    let checks: GhAnswer<PullRequestCheck[]> = { ok: true, value: [check('pass')] }
    const { watch, saved, noticed } = watchOf(
      chat,
      () => ({ ok: true, value: [pr('OPEN', tip)] }),
      () => 0,
      () => checks,
    )
    await watch.run()
    expect(saved.at(-1)).toMatchObject({ checks: 'passing' })
    expect(saved.at(-1)?.checksNotice).toBeUndefined()
    checks = { ok: false, problem: 'offline', message: 'offline' }
    await watch.run()
    expect(saved).toHaveLength(1)
    expect(noticed).not.toHaveBeenCalled()
  })

  it('keeps a notice that was seen, and asks about checks only while it’s open', async () => {
    const { chat, tip } = await place()
    const asked = vi.fn(() => ({ ok: true as const, value: [check('fail')] }))
    let state: BranchPullRequest['state'] = 'OPEN'
    const { watch, saved } = watchOf(
      chat,
      () => ({ ok: true, value: [pr(state, tip)] }),
      () => 0,
      asked,
    )
    await watch.run()
    const tree = chat.worktree as ChatWorktree
    chat.worktree = { ...tree, pr: { ...tree.pr!, checksNotice: { ...tree.pr!.checksNotice!, seen: true } } }
    await watch.run()
    expect((chat.worktree as ChatWorktree).pr?.checksNotice?.seen).toBe(true)
    state = 'MERGED'
    await watch.run()
    expect(asked).toHaveBeenCalledTimes(2)
    expect(saved.at(-1)).toEqual({
      number: 518,
      url: 'https://github.com/me/app/pull/518',
      state: 'MERGED',
      merged: true,
    })
  })
})

describe('checksAt', () => {
  const pr = (head: string): BranchPullRequest => ({
    number: 7,
    url: 'https://github.com/me/app/pull/7',
    state: 'OPEN',
    head,
  })
  it('tells of a fix that went green on a new commit, unseen while it ran', () => {
    const before = { head: 'old', checks: 'failing' } as WorktreePullRequest
    expect(checksAt(pr('new'), [check('pass')], before).checksNotice).toMatchObject({ checks: 'passing', head: 'new' })
    // Green before, green now: nothing to say.
    const green = { head: 'old', checks: 'passing' } as WorktreePullRequest
    expect(checksAt(pr('new'), [check('pass')], green).checksNotice).toBeUndefined()
  })

  it('keeps the notice for the same failures in another order', () => {
    const first = checksAt(pr('a'), [check('fail'), check('fail', 'Lint')], undefined)
    const before = { head: 'a', ...first, checksNotice: { ...first.checksNotice!, seen: true } } as WorktreePullRequest
    expect(checksAt(pr('a'), [check('fail', 'Lint'), check('fail')], before).checksNotice?.seen).toBe(true)
  })
})
