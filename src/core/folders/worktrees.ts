import { execFile, execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import type { Settled } from '@shared/settled'
import type { Chat, ChatWorktree } from '@shared/types'
import { inOwnWorktree } from '@shared/worktrees'
import { repoRootOf } from '../ai/harness/trust'
import { hooksIn, markForeign, NO_HOOKS, runGit } from './run-git'
import { defaultRef } from './settled'

const run = promisify(execFile)

/**
 * A chat's own worktree: a second checkout of the folder's git repo, on a branch of its own, so a
 * harness working there doesn't touch the files another chat (or you) are changing in the folder.
 * The worktrees share the repo's history, so a commit on one branch is there to merge into another.
 * pockagent keeps them in its data folder, one folder per chat, and removes one only when you say.
 */
export class Worktrees {
  /** Worktrees being made, by chat, so two asking at once (a reply and a `!`) get the same one. */
  private readonly making = new Map<string, Promise<ChatWorktree>>()
  /** Worktrees being removed, by top: `ensure` waits for one, then makes it again if it went. */
  private readonly removing = new Map<string, Promise<unknown>>()
  /** Repos `canHave` found a commit in. */
  private readonly committed = new Set<string>()

  /**
   * `dir`: where they're kept, one folder each (the data folder's `worktrees`). `taken`: the tops
   * every chat's worktree has or had (ChatStore.worktreeTops), so a new one doesn't take another
   * chat's: after /clear, the new chat has the worktree named for the old one.
   */
  constructor(
    readonly dir: string,
    private readonly taken: () => Promise<string[]> = async () => [],
  ) {}

  /** Whether `chatId`'s worktree is being made now. */
  isMaking(chatId: string): boolean {
    return this.making.has(chatId)
  }

  /**
   * `chat`'s own worktree, made now if it's wanted (`new`), or made again where it was if it was
   * removed when the chat was done (15.3) or its folder was deleted by hand; got ready by `prepare`
   * (its port and setup, 15.1b) and `save`d to the chat once it is. Asked again while it's being
   * made, the same one comes back, rather than `git worktree add` failing on a folder that's there
   * by then.
   */
  async ensure(
    chat: Pick<Chat, 'id' | 'folder' | 'worktree'>,
    save: (made: ChatWorktree) => Promise<unknown>,
    prepare: (made: ChatWorktree) => Promise<ChatWorktree> = async (made) => made,
  ): Promise<ChatWorktree | null> {
    if (!chat.worktree) return null
    const had = chat.worktree === 'new' ? null : chat.worktree
    // Being removed (tidied, or from Worktrees…): once it's gone, it's made again below.
    const going = had && this.removing.get(had.top)
    if (going) await going.catch(() => {})
    if (had && !had.removedAt && existsSync(had.top)) return had
    const making = this.making.get(chat.id)
    if (making) return making
    const made = (had ? this.restore(had) : this.create(chat.folder!, chat.id)).then(async (tree) => {
      // Getting it ready never loses it: one that fails is still the chat's, made and saved. A
      // fork's code (15.11) never gets setup: its install scripts would run with the user's rights.
      const ready = tree.foreign ? tree : await prepare(tree).catch(() => tree)
      await save(ready)
      return ready
    })
    this.making.set(chat.id, made)
    try {
      return await made
    } finally {
      this.making.delete(chat.id)
    }
  }

  /** Whether `path` is in one of these worktrees (or where one was). */
  holds(path: string): boolean {
    return path.startsWith(`${this.dir}/`)
  }

  /**
   * Whether `folder` is in a git repo with a commit, so it can have a worktree: a worktree starts
   * from a commit, and a repo made with `git init` has none until its first. A yes is kept, as a
   * repo with a commit keeps having one, so git runs (and blocks main) once per repo, not on every
   * new chat and Settings page.
   */
  canHave(folder: string): boolean {
    const root = repoRootOf(folder)
    if (!root) return false
    if (this.committed.has(root)) return true
    try {
      execFileSync('git', ['rev-parse', '--verify', '--quiet', 'HEAD'], { cwd: root, stdio: 'ignore', timeout: 5_000 })
      this.committed.add(root)
      return true
    } catch {
      return false
    }
  }

  /**
   * Makes a worktree for `chatId` from the repo's current commit (HEAD), on a new branch named for
   * the chat (`pockagent/<id>`). A chat that had one before, removed, gets its branch back, with
   * what it committed there. Where another chat has that name (it started over from this one, and
   * took its worktree), it's `<id>-2`, `-3` and so on. Where `folder` is below the repo's top, the
   * chat works in the same folder inside the worktree.
   */
  async create(folder: string, chatId: string): Promise<ChatWorktree> {
    const root = repoRootOf(folder)
    if (!root) throw new Error('The folder isn’t in a git repo, so it can’t have a worktree.')
    const taken = new Set(await this.taken().catch(() => []))
    const named = (n: number): string => `${chatId.slice(0, 8)}${n > 1 ? `-${n}` : ''}`
    let n = 1
    while (taken.has(join(this.dir, `${basename(root)}-${named(n)}`))) n++
    const id = named(n)
    const branch = `pockagent/${id}`
    const top = join(this.dir, `${basename(root)}-${id}`)
    await mkdir(this.dir, { recursive: true })
    const had = await git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]).then(
      () => true,
      () => false,
    )
    const from = had ? null : (await git(root, ['rev-parse', 'HEAD'])).trim()
    await git(root, ['worktree', 'add', ...(had ? [top, branch] : ['-b', branch, top, from!])])
    const inside = folder.slice(root.length)
    // Made at `from`: a branch nothing happened on, which a switch (15.11) may delete.
    return { path: join(top, inside), top, branch, repo: root, ...(from && { from }) }
  }

  /**
   * Makes `tree` again at the same path (15.3), so a harness session saved there carries on: from
   * its branch, or, when that went (merged and deleted), a branch of the same name from the default
   * branch after a fetch, not from whatever the folder has checked out. What setup did is done
   * again by `ensure`'s `prepare`.
   */
  async restore(tree: ChatWorktree): Promise<ChatWorktree> {
    // A registration left by a folder deleted by hand would stop `worktree add`.
    await git(tree.repo, ['worktree', 'prune']).catch(() => {})
    await mkdir(this.dir, { recursive: true })
    const branch = await git(tree.repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${tree.branch}`]).then(
      () => true,
      () => false,
    )
    // What the switch that made it said (15.11) holds as long as the branch does.
    const kept = {
      ...(tree.borrowed && { borrowed: true }),
      ...(tree.foreign && { foreign: true }),
      ...(tree.from && { from: tree.from }),
    }
    // A fork's code (15.11): checked out with no hooks of the repo's, and marked so none run later.
    const hooks = tree.foreign ? NO_HOOKS : []
    const marked = async <T>(made: T): Promise<T> => {
      if (tree.foreign) await markForeign(tree.top)
      return made
    }
    if (branch) {
      const added = await git(tree.repo, [...hooks, 'worktree', 'add', tree.top, tree.branch]).then(
        () => null,
        (error: Error) => error,
      )
      if (added) {
        // A branch the chat took by its own name (15.11) that you've checked out since: git keeps
        // a branch in one checkout, so the chat gets one of its own from that branch's tip.
        if (!tree.borrowed || !/already (checked out|used by worktree)/.test(added.message)) throw added
        const own = `pockagent/${basename(tree.top).slice(-8)}-${tree.branch.replace(/[^a-zA-Z0-9._-]+/g, '-')}`
        await git(tree.repo, [...hooks, 'worktree', 'add', '-b', own, tree.top, tree.branch])
        return marked({
          path: tree.path,
          top: tree.top,
          branch: own,
          repo: tree.repo,
          ...(tree.foreign && { foreign: true }),
        })
      }
      return marked({ path: tree.path, top: tree.top, branch: tree.branch, repo: tree.repo, ...kept })
    } else {
      const remote = (await git(tree.repo, ['remote']).catch(() => '')).split('\n').find(Boolean)
      if (remote) await git(tree.repo, ['fetch', '--quiet', remote]).catch(() => {})
      // A branch gone here but not merged away (deleted by hand, or the chat's work only pushed)
      // comes back from the remote's copy, so what was pushed isn't lost (end review of Phase 15).
      const pushed =
        remote && !tree.branchDeleted
          ? await git(tree.repo, ['rev-parse', '--verify', '--quiet', `refs/remotes/${remote}/${tree.branch}`]).then(
              () => `refs/remotes/${remote}/${tree.branch}`,
              () => null,
            )
          : null
      const from = pushed ?? (await defaultRef(tree.repo)) ?? 'HEAD'
      await git(tree.repo, [
        ...hooks,
        'worktree',
        'add',
        pushed ? '--track' : '--no-track',
        '-b',
        tree.branch,
        tree.top,
        from,
      ])
    }
    return marked({
      path: tree.path,
      top: tree.top,
      branch: tree.branch,
      repo: tree.repo,
      ...(tree.foreign && { foreign: true }),
    })
  }

  /**
   * Runs `remove` for the worktree at `top` with nothing else removing it meanwhile, and `ensure`
   * waiting for it (Review 1 of Phase 15): tidying, Worktrees… and a done chat's Remove each look
   * again inside, so a reply that started while GitHub was being asked keeps its worktree, and one
   * that starts after gets it made again rather than losing it mid-reply.
   */
  async whileRemoving<T>(top: string, remove: () => Promise<T>): Promise<T> {
    for (let going = this.removing.get(top); going; going = this.removing.get(top)) await going.catch(() => {})
    const removing = remove()
    this.removing.set(top, removing)
    try {
      return await removing
    } finally {
      if (this.removing.get(top) === removing) this.removing.delete(top)
    }
  }

  /** The worktrees here: every folder in the worktrees folder. */
  async list(): Promise<string[]> {
    const names = await readdir(this.dir).catch(() => [] as string[])
    return names.filter((name) => !name.startsWith('.')).map((name) => join(this.dir, name))
  }

  /**
   * A worktree for `chatId`, a fork of a chat working in `from`: a new branch from `from`'s, with its
   * changes not committed yet copied over, so the fork has the files its replies say were changed.
   * Each then works apart from the other.
   */
  async fork(from: ChatWorktree, chatId: string): Promise<ChatWorktree> {
    const id = chatId.slice(0, 8)
    const branch = `pockagent/${id}`
    const top = join(this.dir, `${basename(from.repo)}-${id}`)
    await mkdir(this.dir, { recursive: true })
    const tip = (await git(from.repo, ['rev-parse', from.branch])).trim()
    // A fork's code runs no hooks of the repo's as it's checked out, and is marked so none run later.
    await git(from.repo, [...(from.foreign ? NO_HOOKS : []), 'worktree', 'add', '-b', branch, top, tip])
    if (from.foreign) await markForeign(top)
    // A fork of a fork's code (15.11) is that code too.
    const made: ChatWorktree = {
      path: join(top, from.path.slice(from.top.length)),
      top,
      branch,
      repo: from.repo,
      from: tip,
      ...(from.foreign && { foreign: true }),
    }
    const scratch = await mkdtemp(join(tmpdir(), 'pockagent-fork-'))
    try {
      const patch = await uncommitted(from.top, true)
      if (patch) {
        await writeFile(join(scratch, 'changes.patch'), patch)
        await git(top, ['apply', '--binary', join(scratch, 'changes.patch')])
      }
    } catch (error) {
      // A fork without the changes isn't the fork asked for: nothing of it stays.
      await this.remove(made, true, true).catch(() => {})
      throw error
    } finally {
      await rm(scratch, { recursive: true, force: true })
    }
    return made
  }

  /**
   * A worktree for `chatId`, a fork of a chat working in `folder` itself: a new branch from the
   * repo's current commit, with the folder's changes not committed yet copied over.
   */
  async forkFolder(folder: string, chatId: string): Promise<ChatWorktree> {
    const root = repoRootOf(folder)
    if (!root) throw new Error('The folder isn’t in a git repo, so it can’t have a worktree.')
    return this.fork({ path: folder, top: root, branch: 'HEAD', repo: root }, chatId)
  }

  /**
   * A worker's copy (hand_off) of `from` (a chat's worktree, or the folder itself): a fork, with
   * what wasn't committed there committed in the copy as one commit, so the worker's own work is
   * the commits after `base`, to cherry-pick from the parent's folder, and its copy can be judged
   * unchanged when it ends (`settleCopy`). Its commits run no hooks: they're pockagent's
   * bookkeeping on a branch of its own.
   */
  async copyForWorker(from: ChatWorktree | string, chatId: string): Promise<{ tree: ChatWorktree; base: string }> {
    const tree = typeof from === 'string' ? await this.forkFolder(from, chatId) : await this.fork(from, chatId)
    try {
      if ((await git(tree.top, ['status', '--porcelain', '--untracked-files=normal'])).trim()) {
        await git(tree.top, ['add', '-A'])
        await git(tree.top, [...NO_HOOKS, 'commit', '-q', '--no-verify', '-m', COPIED_CHANGES])
      }
      return { tree, base: (await git(tree.top, ['rev-parse', 'HEAD'])).trim() }
    } catch (error) {
      await this.remove(tree, true, true).catch(() => {})
      throw error
    }
  }

  /**
   * A worker's copy once it's done: removed, branch and all, when it changed nothing since `base`;
   * else what it left uncommitted is committed on its branch (`message`), and what it did is said:
   * how many commits, and the files they change.
   */
  async settleCopy(
    tree: ChatWorktree,
    base: string,
    message: string,
  ): Promise<{ removed: true } | { commits: number; stat: string; committedLeft: boolean }> {
    if (!existsSync(tree.top)) return { removed: true }
    const left = !!(await git(tree.top, ['status', '--porcelain', '--untracked-files=normal'])).trim()
    const count = async (): Promise<number> =>
      Number((await git(tree.top, ['rev-list', '--count', `${base}..HEAD`])).trim()) || 0
    if (!left && (await count()) === 0) {
      await this.remove(tree, false, true)
      return { removed: true }
    }
    if (left) {
      await git(tree.top, ['add', '-A'])
      await git(tree.top, [...NO_HOOKS, 'commit', '-q', '--no-verify', '-m', message])
    }
    const stat = (await git(tree.top, ['diff', '--stat', `${base}..HEAD`])).trim()
    return { commits: await count(), stat, committedLeft: left }
  }

  /**
   * The changes not committed yet in `folder` (a worktree's, or the folder's own), new files too, as
   * a diff: what start_chat hands a reviewer that can't read the folder itself. Only the folder's,
   * so a project in a bigger repo doesn't hand over the rest. '' for none, and null outside git.
   */
  async changes(folder: string): Promise<string | null> {
    return repoRootOf(folder) ? uncommitted(folder, false, true) : null
  }

  /**
   * A chat's worktree once its project changes to `folder` (or it's unlinked, null). A folder in the
   * same repo keeps the worktree and works in that folder inside it, as `create` places one. A folder
   * in another repo, or none, can't use it: it's removed (its branch stays), refused as `remove`
   * refuses one with changes not committed, and the chat gets a new one there on its next working
   * reply if the folder can have one. Before, the chat kept working in the old repo's worktree while
   * its chip named the new project.
   */
  async moveTo(worktree: ChatWorktree | 'new' | null, folder: string | null): Promise<ChatWorktree | 'new' | null> {
    if (!worktree) return null
    if (worktree !== 'new') {
      // By path as given: the same repo reached through a symlink counts as another, so its
      // worktree goes (refused while it has changes, its branch kept) rather than being kept.
      if (folder && repoRootOf(folder) === worktree.repo) {
        return { ...worktree, path: join(worktree.top, folder.slice(worktree.repo.length)) }
      }
      await this.remove(worktree).catch((error: Error) => {
        if (!(error instanceof UncommittedChanges)) throw error
        throw new Error(`${error.message} Commit them, or turn off Its own worktree, before changing the project.`, {
          cause: error,
        })
      })
    }
    return folder && this.canHave(folder) ? 'new' : null
  }

  /**
   * Removes a worktree. Its branch stays, with every commit on it, unless `branchToo` (a copy that
   * was never used). One with changes not committed is refused, saying so, unless `force`.
   */
  async remove(worktree: ChatWorktree, force = false, branchToo = false): Promise<void> {
    // Deleted outside pockagent: git is told it's gone (its branch stays), rather than `git status`
    // failing in a folder that isn't there and the chat never getting rid of it.
    if (!existsSync(worktree.top)) {
      if (existsSync(worktree.repo)) await git(worktree.repo, ['worktree', 'prune']).catch(() => {})
      if (branchToo) await git(worktree.repo, ['branch', '-D', worktree.branch]).catch(() => {})
      return
    }
    if (!force) {
      // New files said whatever `status.showUntrackedFiles` is set to.
      const changed = (await git(worktree.top, ['status', '--porcelain', '--untracked-files=normal'])).trim()
      if (changed) {
        const files = changed.split('\n').length
        throw new UncommittedChanges(
          `Its worktree has ${files} changed ${files === 1 ? 'file' : 'files'} not committed.`,
        )
      }
    }
    await git(worktree.repo, ['worktree', 'remove', ...(force ? ['--force'] : []), worktree.top])
    if (branchToo) await git(worktree.repo, ['branch', '-D', worktree.branch])
  }
}

/** The commit in a worker's copy that holds what its parent hadn't committed (copyForWorker). */
export const COPIED_CHANGES = 'pockagent: changes not committed yet when the worker started'

/** `remove` refused: the worktree has changes not committed. */
class UncommittedChanges extends Error {}

/**
 * Removes the worktree at `top` that `answer` (15.2's `settled`) judged, and its branch when that
 * said the branch can go too, after looking that neither moved since: a commit made while GitHub was
 * being asked keeps the worktree, and keeps a branch that moved. Without `force` git also refuses
 * one with changes. A folder deleted by hand is pruned. The branch going is the part that may not
 * happen (checked out in another worktree since, say): the worktree is gone either way, and
 * `branchDeleted` says which.
 */
export async function removeJudged(
  where: { repo: string; top: string; branch: string | null },
  answer: Pick<Settled, 'gone' | 'branchDeletable' | 'at'>,
  force = false,
): Promise<{ branchDeleted: boolean }> {
  if (answer.gone) await runGit(where.repo, ['worktree', 'prune'])
  else {
    const head = await runGit(where.top, ['rev-parse', '--verify', '--quiet', 'HEAD']).catch(() => null)
    if (head !== answer.at.head) throw new Error('Something changed in it since it was looked at, so it stayed.')
    await runGit(where.repo, ['worktree', 'remove', ...(force ? ['--force'] : []), where.top])
  }
  if (!answer.branchDeletable || !where.branch) return { branchDeleted: false }
  const tip = await runGit(where.repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${where.branch}`]).catch(
    () => null,
  )
  if (!tip || tip !== answer.at.branch) return { branchDeleted: false }
  // `-D`: a squash merge leaves it looking unmerged to git, and `settled` checked it merged.
  return runGit(where.repo, ['branch', '-D', where.branch]).then(
    () => ({ branchDeleted: true }),
    () => ({ branchDeleted: false }),
  )
}

/**
 * Where `chat`'s files are for `!` commands, the `@` menu and Link code (15.1): its own worktree,
 * made now if it's wanted and a harness works in it, else its folder. Null with no folder.
 */
export async function chatFilesFolder(
  chat: Chat,
  worktrees: Worktrees,
  save: (made: ChatWorktree) => Promise<unknown>,
  prepare?: (made: ChatWorktree) => Promise<ChatWorktree>,
): Promise<string | null> {
  return (await chatFiles(chat, worktrees, save, prepare)).folder
}

/** `chatFilesFolder`, with the worktree it's in, if any: its port goes to commands run there. */
export async function chatFiles(
  chat: Chat,
  worktrees: Worktrees,
  save: (made: ChatWorktree) => Promise<unknown>,
  prepare?: (made: ChatWorktree) => Promise<ChatWorktree>,
): Promise<{ folder: string | null; tree: ChatWorktree | null }> {
  if (!inOwnWorktree(chat)) return { folder: chat.folder, tree: null }
  const made = await worktrees.ensure(chat, save, prepare).catch((error: Error) => {
    throw new Error(
      `Couldn’t make this chat’s own worktree: ${error.message.replace(/\.?$/, '.')} Turn off Its own worktree in the mode menu to work in the folder.`,
      { cause: error },
    )
  })
  return { folder: made?.path ?? chat.folder, tree: made }
}

/**
 * What's changed in the repo at `top` since its last commit, new files too, as a diff: made from a
 * tree written with an index of its own, so the repo's own index (what you've staged) isn't touched.
 * `only`: what's changed in `top` and below, where it's a folder inside the repo.
 */
async function uncommitted(top: string, binary: boolean, only = false): Promise<string> {
  const scratch = await mkdtemp(join(tmpdir(), 'pockagent-diff-'))
  const here = only ? ['--', '.'] : []
  try {
    const env = { ...process.env, GIT_INDEX_FILE: join(scratch, 'index') }
    await git(top, ['read-tree', 'HEAD'], env)
    await git(top, ['add', '-A', ...here], env)
    const tree = (await git(top, ['write-tree'], env)).trim()
    return await git(top, ['diff', ...(binary ? ['--binary'] : []), 'HEAD', tree, ...here])
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

async function git(cwd: string, args: string[], env?: NodeJS.ProcessEnv): Promise<string> {
  try {
    return (
      await run('git', [...hooksIn(cwd), ...args], {
        cwd,
        timeout: 30_000,
        maxBuffer: 64 * 1024 * 1024,
        ...(env && { env }),
      })
    ).stdout
  } catch (error) {
    const said = (error as { stderr?: string }).stderr?.trim()
    throw new Error(said ? `git ${args[0]}: ${said.split('\n').at(-1)}` : `git ${args[0]} failed.`, { cause: error })
  }
}
