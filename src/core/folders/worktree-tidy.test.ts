import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Chat, ChatWorktree } from '@shared/types'
import { KEPT_AGAIN_MS, UNDO_GRACE_MS, WorktreeTidy, type TidyDeps } from './worktree-tidy'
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
    getChat: async (id) => chats.find((c) => c.id === id) ?? null,
    worktreeTops: async () => chats.flatMap((c) => (c.worktree && c.worktree !== 'new' ? [c.worktree.top] : [])),
    saveWorktree: async (id, tree) => {
      saved.push(tree)
      const chat = chats.find((c) => c.id === id)!
      chat.worktree = tree
    },
    pullRequests: async () => null,
    busy: () => false,
    replying: () => false,
    enabled: () => true,
    now: () => NOW,
    ...deps,
  })
  return { tidy, saved }
}

const branches = (repo: string) => git(repo, 'branch', '--format=%(refname:short)').split('\n')

/** Every file in `top` last changed long ago, as a worktree left a while back is. */
const age = (top: string) => execFileSync('find', [top, '-exec', 'touch', '-h', '-t', '202001010000', '{}', '+'])

/** A merged pull request from the branch, at `head`. */
const mergedAt = (head: string) => ({
  ok: true as const,
  value: [{ number: 518, state: 'MERGED' as const, head, url: 'https://github.com/me/app/pull/518' }],
})

/** A worktree with a commit pushed, so tidying it asks GitHub whether it merged. */
async function pushedTree(repo: string, worktrees: Worktrees) {
  const tree = await worktrees.create(repo, 'abcdef12-0000')
  writeFileSync(join(tree.top, 'a.txt'), 'two\n')
  git(tree.top, 'commit', '-qam', 'Two')
  git(tree.top, 'push', '-q', 'origin', tree.branch)
  return { tree, tip: git(tree.top, 'rev-parse', 'HEAD') }
}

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

  it('tidies a worker’s copy (hand_off) once its parent is done, never before', async () => {
    const { repo, worktrees } = place()
    const tree = await worktrees.create(repo, 'abcdef12-0000')
    const worker = { ...chatWith(tree, null), handOff: 'h1', startedFrom: 'parent' } as Chat
    const parent = { id: 'parent', title: 'Parent', archivedAt: null } as unknown as Chat
    await tidyOf(worktrees, [parent, worker]).tidy.run()
    expect(existsSync(tree.top)).toBe(true)
    parent.archivedAt = NOW - UNDO_GRACE_MS - 1
    await tidyOf(worktrees, [parent, worker]).tidy.run()
    expect(existsSync(tree.top)).toBe(false)
  })

  it('removes a worker’s copy kept only for its commits, leaving its branch to bring them in from', async () => {
    const { repo, worktrees } = place()
    const tree = await worktrees.create(repo, 'abcdef12-0000')
    writeFileSync(join(tree.top, 'a.txt'), 'two\n')
    git(tree.top, 'commit', '-qam', 'Worker: two')
    const parent = { id: 'parent', title: 'Parent', archivedAt: NOW - UNDO_GRACE_MS - 1 } as unknown as Chat
    const worker = { ...chatWith(tree, null), handOff: 'h1', startedFrom: 'parent' } as Chat
    await tidyOf(worktrees, [parent, worker]).tidy.run()
    expect(existsSync(tree.top)).toBe(false)
    expect(branches(repo)).toContain(tree.branch)
    // A chat's own worktree with commits found nowhere else stays.
    const own = await worktrees.create(repo, 'bcdef123-0000')
    writeFileSync(join(own.top, 'b.txt'), 'b\n')
    git(own.top, 'add', 'b.txt')
    git(own.top, 'commit', '-qm', 'Mine')
    await tidyOf(worktrees, [chatWith(own)]).tidy.run()
    expect(existsSync(own.top)).toBe(true)
  })

  it('keeps a worker’s copy whose commits are on a detached HEAD, where removing it would lose them', async () => {
    const { repo, worktrees } = place()
    const tree = await worktrees.create(repo, 'abcdef12-0000')
    git(tree.top, 'checkout', '-q', '--detach')
    writeFileSync(join(tree.top, 'a.txt'), 'two\n')
    git(tree.top, 'commit', '-qam', 'Detached')
    const parent = { id: 'parent', title: 'Parent', archivedAt: NOW - UNDO_GRACE_MS - 1 } as unknown as Chat
    const worker = { ...chatWith(tree, null), handOff: 'h1', startedFrom: 'parent' } as Chat
    await tidyOf(worktrees, [parent, worker]).tidy.run()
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
    // What it was made from goes with it (15.11), so a switch can tell if anything happened on it.
    expect(back).toEqual({ path: tree.path, top: tree.top, branch: tree.branch, repo, from: tree.from })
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

describe('tidying while something else happens (Review 1 of Phase 15)', () => {
  it('leaves one a reply started in while GitHub was being asked', async () => {
    const { repo, worktrees } = place()
    const { tree, tip } = await pushedTree(repo, worktrees)
    let replying = false
    const { tidy } = tidyOf(worktrees, [chatWith(tree)], {
      busy: () => replying,
      pullRequests: async () => ((replying = true), mergedAt(tip)),
    })
    await tidy.run()
    expect(existsSync(tree.top)).toBe(true)
    expect(branches(repo)).toContain(tree.branch)
  })

  it('keeps a commit made while GitHub was being asked: worktree and branch stay', async () => {
    const { repo, worktrees } = place()
    const { tree, tip } = await pushedTree(repo, worktrees)
    const chat = chatWith(tree)
    const { tidy } = tidyOf(worktrees, [chat], {
      pullRequests: async () => {
        writeFileSync(join(tree.top, 'a.txt'), 'three\n')
        git(tree.top, 'commit', '-qam', 'Three')
        return mergedAt(tip)
      },
    })
    await tidy.run()
    expect(existsSync(tree.top)).toBe(true)
    expect(git(repo, 'log', '-1', '--format=%s', tree.branch)).toBe('Three')
    expect((chat.worktree as ChatWorktree).removedAt).toBeUndefined()
  })

  it('leaves one brought back from Done while GitHub was being asked', async () => {
    const { repo, worktrees } = place()
    const { tree, tip } = await pushedTree(repo, worktrees)
    const chat = chatWith(tree)
    const { tidy } = tidyOf(worktrees, [chat], {
      pullRequests: async () => ((chat.archivedAt = null), mergedAt(tip)),
    })
    await tidy.run()
    expect(existsSync(tree.top)).toBe(true)
  })

  it('leaves one a chat not done is linked to, as from Worktrees… or New chat there', async () => {
    const { repo, worktrees } = place()
    const tree = await worktrees.create(repo, 'abcdef12-0000')
    const linked = { id: 'other', folder: tree.top, worktree: null, archivedAt: null } as unknown as Chat
    await tidyOf(worktrees, [chatWith(tree), linked]).tidy.run()
    expect(existsSync(tree.top)).toBe(true)
  })

  it('doesn’t write back a worktree turned off while it was being judged', async () => {
    const { repo, worktrees } = place()
    const tree = await worktrees.create(repo, 'abcdef12-0000')
    writeFileSync(join(tree.top, 'a.txt'), 'changed\n')
    const chat = chatWith(tree)
    const { tidy, saved } = tidyOf(worktrees, [chat], {
      // Turned off from the mode menu while git was asked.
      busy: () => ((chat.worktree = null), false),
    })
    await tidy.run()
    expect(saved).toEqual([])
    expect(chat.worktree).toBeNull()
  })

  it('still says it went when its branch is checked out elsewhere and so stays', async () => {
    const { repo, worktrees } = place()
    const tree = await worktrees.create(repo, 'abcdef12-0000')
    git(tree.top, 'switch', '-q', '-c', 'scratch')
    git(repo, 'switch', '-q', tree.branch)
    const chat = chatWith(tree)
    await tidyOf(worktrees, [chat]).tidy.run()
    expect(existsSync(tree.top)).toBe(false)
    expect(branches(repo)).toContain(tree.branch)
    expect(chat.worktree).toMatchObject({ removedAt: NOW })
    expect((chat.worktree as ChatWorktree).branchDeleted).toBeUndefined()
  })

  it('makes a worktree again when a reply asks for it while it’s being removed', async () => {
    const { repo, worktrees } = place()
    const tree = await worktrees.create(repo, 'abcdef12-0000')
    let release = (): void => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const removing = worktrees.whileRemoving(tree.top, async () => {
      await gate
      git(repo, 'worktree', 'remove', tree.top)
    })
    // The reply read the chat before the removal was saved: no removedAt.
    const ensured = worktrees.ensure(chatWith(tree, null), async () => {})
    release()
    await removing
    expect(await ensured).toMatchObject({ top: tree.top, branch: tree.branch })
    expect(existsSync(join(tree.top, 'a.txt'))).toBe(true)
  })
})

describe('tidying, end review of Phase 15', () => {
  it('leaves one pockagent is waiting to merge from, and Remove… refuses it', async () => {
    const { repo, worktrees } = place()
    const tree = await worktrees.create(repo, 'abcdef12-0000')
    const chat = chatWith(tree)
    const merging = (top: string) => (top === tree.top ? 518 : null)
    await tidyOf(worktrees, [chat], { merging }).tidy.run()
    expect(existsSync(tree.top)).toBe(true)
    writeFileSync(join(tree.top, 'a.txt'), 'changed\n')
    await tidyOf(worktrees, [chat]).tidy.run()
    await expect(tidyOf(worktrees, [chat], { merging }).tidy.removeKept(chat.id)).rejects.toThrow(
      'pockagent is waiting to merge #518 from it. Cancel that first.',
    )
    expect(existsSync(tree.top)).toBe(true)
  })

  it('judges a kept one again only once something in it moved, or hours later', async () => {
    const { repo, worktrees } = place()
    const tree = await worktrees.create(repo, 'abcdef12-0000')
    writeFileSync(join(tree.top, 'a.txt'), 'changed\n')
    const chat = chatWith(tree)
    let now = NOW
    const { tidy } = tidyOf(worktrees, [chat], { now: () => now })
    await tidy.run()
    expect(chat.worktree).toMatchObject({ kept: [{ kind: 'changes', files: 1 }] })
    // Put back as it was: an edit to a file moves nothing it looks at, so it isn't judged yet.
    writeFileSync(join(tree.top, 'a.txt'), 'one\n')
    now += 60_000
    await tidy.run()
    expect(existsSync(tree.top)).toBe(true)
    now += KEPT_AGAIN_MS
    await tidy.run()
    expect(existsSync(tree.top)).toBe(false)
  })

  it('judges a kept one again at once after a commit there', async () => {
    const { repo, worktrees } = place()
    const tree = await worktrees.create(repo, 'abcdef12-0000')
    writeFileSync(join(tree.top, 'a.txt'), 'changed\n')
    const chat = chatWith(tree)
    const { tidy } = tidyOf(worktrees, [chat])
    await tidy.run()
    git(tree.top, 'commit', '-qam', 'Two')
    git(tree.top, 'push', '-q', 'origin', tree.branch)
    await tidy.run()
    expect(existsSync(tree.top)).toBe(false)
    expect(branches(repo)).toContain(tree.branch)
  })
})

describe('Remove… on a kept worktree', () => {
  it('removes what the note said would go, and keeps the branch', async () => {
    const { repo, worktrees } = place()
    const tree = await worktrees.create(repo, 'abcdef12-0000')
    writeFileSync(join(tree.top, 'a.txt'), 'changed\n')
    const chat = chatWith(tree)
    const { tidy } = tidyOf(worktrees, [chat])
    await tidy.run()
    await tidy.removeKept(chat.id)
    expect(existsSync(tree.top)).toBe(false)
    expect(branches(repo)).toContain(tree.branch)
    expect(chat.worktree).toMatchObject({ removedAt: NOW })
  })

  it('removes nothing that changed since the note said, nor while the chat replies', async () => {
    const { repo, worktrees } = place()
    const tree = await worktrees.create(repo, 'abcdef12-0000')
    writeFileSync(join(tree.top, 'a.txt'), 'changed\n')
    const chat = chatWith(tree)
    const { tidy } = tidyOf(worktrees, [chat])
    await tidy.run()
    writeFileSync(join(tree.top, 'new.txt'), 'written since\n')
    await expect(tidy.removeKept(chat.id)).rejects.toThrow('It changed since: 2 changed files')
    expect(existsSync(join(tree.top, 'new.txt'))).toBe(true)
    expect(chat.worktree).toMatchObject({ kept: [{ kind: 'changes', files: 2 }] })
    const replying = tidyOf(worktrees, [chat], { replying: () => true }).tidy
    await expect(replying.removeKept(chat.id)).rejects.toThrow('replying')
    expect(existsSync(tree.top)).toBe(true)
  })
})

describe('the purge’s leftovers', () => {
  it('removes a worktree no chat has when nothing is lost, and leaves one with changes', async () => {
    const { repo, worktrees } = place()
    const clean = await worktrees.create(repo, 'aaaaaaaa-0000')
    const changed = await worktrees.create(repo, 'bbbbbbbb-0000')
    const kept = await worktrees.create(repo, 'cccccccc-0000')
    writeFileSync(join(changed.top, 'new.txt'), 'x')
    for (const tree of [clean, changed, kept]) age(tree.top)
    const { tidy } = tidyOf(worktrees, [chatWith(kept, null)])
    expect(await tidy.sweep()).toBe(1)
    expect(existsSync(clean.top)).toBe(false)
    expect(branches(repo)).not.toContain(clean.branch)
    expect(existsSync(changed.top)).toBe(true)
    expect(existsSync(kept.top)).toBe(true)
  })
})

describe('the purge’s leftovers, carefully', () => {
  it('leaves one made in the last hour, as a chat’s still being set up is, and one a chat is linked to', async () => {
    const { repo, worktrees } = place()
    const fresh = await worktrees.create(repo, 'aaaaaaaa-0000')
    const linkedTo = await worktrees.create(repo, 'bbbbbbbb-0000')
    age(linkedTo.top)
    const linked = { id: 'other', folder: join(linkedTo.top), worktree: null, archivedAt: null } as unknown as Chat
    expect(await tidyOf(worktrees, [linked]).tidy.sweep()).toBe(0)
    expect(existsSync(fresh.top)).toBe(true)
    expect(existsSync(linkedTo.top)).toBe(true)
  })
})

describe('a done chat whose worktree was already removed', () => {
  /** A pushed worktree removed from Worktrees…, its chat then marked done after "#518 merged". */
  async function removedFirst() {
    const { repo, worktrees } = place()
    const { tree, tip } = await pushedTree(repo, worktrees)
    git(repo, 'worktree', 'remove', tree.top)
    const pr = { number: 518, url: 'https://github.com/me/app/pull/518', state: 'MERGED' as const, merged: true }
    const chat = chatWith({ ...tree, removedAt: 1, pr })
    return { repo, worktrees, tree, tip, chat }
  }

  it('deletes its merged branch on its own, once', async () => {
    const { repo, worktrees, tree, tip, chat } = await removedFirst()
    let asked = 0
    const { tidy } = tidyOf(worktrees, [chat], { pullRequests: async () => (asked++, mergedAt(tip)) })
    await tidy.run()
    expect(branches(repo)).toEqual(['main'])
    expect(chat.worktree).toMatchObject({ removedAt: 1, branchDeleted: true })
    await tidy.run()
    expect(asked).toBe(1)
    expect(existsSync(tree.top)).toBe(false)
  })

  it('keeps a branch with a commit after the merge, and doesn’t ask again', async () => {
    const { repo, worktrees, tree, tip, chat } = await removedFirst()
    git(repo, 'branch', '-f', tree.branch, git(repo, 'commit-tree', '-p', tip, '-m', 'Late', `${tip}^{tree}`))
    let asked = 0
    const { tidy } = tidyOf(worktrees, [chat], { pullRequests: async () => (asked++, mergedAt(tip)) })
    await tidy.run()
    await tidy.run()
    expect(branches(repo)).toContain(tree.branch)
    expect(chat.worktree).toMatchObject({ branchKept: true })
    expect(asked).toBe(1)
  })

  it('asks again next time when GitHub couldn’t answer, and does nothing without a merged pull request', async () => {
    const { repo, worktrees, tree, chat } = await removedFirst()
    const signedOut = { ok: false as const, problem: 'signed-out' as const, message: 'gh auth login' }
    await tidyOf(worktrees, [chat], { pullRequests: async () => signedOut }).tidy.run()
    expect(branches(repo)).toContain(tree.branch)
    expect((chat.worktree as ChatWorktree).branchKept).toBeUndefined()
    const notMerged = chatWith({ ...(chat.worktree as ChatWorktree), pr: undefined })
    let asked = 0
    await tidyOf(worktrees, [notMerged], { pullRequests: async () => (asked++, null) }).tidy.run()
    expect(asked).toBe(0)
  })

  it('leaves it once the chat isn’t done, or its worktree was made again, while GitHub was asked', async () => {
    const { repo, worktrees, tree, tip, chat } = await removedFirst()
    const { tidy } = tidyOf(worktrees, [chat], {
      pullRequests: async () => {
        chat.archivedAt = null
        return mergedAt(tip)
      },
    })
    await tidy.tidyBranch(chat)
    expect(branches(repo)).toContain(tree.branch)
    expect((chat.worktree as ChatWorktree).branchDeleted).toBeUndefined()
  })
})
