import { execFile, execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import type { Chat, ChatWorktree } from '@shared/types'
import { inOwnWorktree } from '@shared/worktrees'
import { repoRootOf } from '../ai/harness/trust'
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

  /** `dir`: where they're kept, one folder each (the data folder's `worktrees`). */
  constructor(readonly dir: string) {}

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
    if (had && !had.removedAt && existsSync(had.top)) return had
    const making = this.making.get(chat.id)
    if (making) return making
    const made = (had ? this.restore(had) : this.create(chat.folder!, chat.id)).then(async (tree) => {
      // Getting it ready never loses it: one that fails is still the chat's, made and saved.
      const ready = await prepare(tree).catch(() => tree)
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
   * from a commit, and a repo made with `git init` has none until its first.
   */
  canHave(folder: string): boolean {
    const root = repoRootOf(folder)
    if (!root) return false
    try {
      execFileSync('git', ['rev-parse', '--verify', '--quiet', 'HEAD'], { cwd: root, stdio: 'ignore', timeout: 5_000 })
      return true
    } catch {
      return false
    }
  }

  /**
   * Makes a worktree for `chatId` from the repo's current commit (HEAD), on a new branch named for
   * the chat (`pockagent/<id>`). A chat that had one before, removed, gets its branch back, with
   * what it committed there. Where `folder` is below the repo's top, the chat works in the same
   * folder inside the worktree.
   */
  async create(folder: string, chatId: string): Promise<ChatWorktree> {
    const root = repoRootOf(folder)
    if (!root) throw new Error('The folder isn’t in a git repo, so it can’t have a worktree.')
    const id = chatId.slice(0, 8)
    const branch = `pockagent/${id}`
    const top = join(this.dir, `${basename(root)}-${id}`)
    await mkdir(this.dir, { recursive: true })
    const had = await git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]).then(
      () => true,
      () => false,
    )
    await git(root, ['worktree', 'add', ...(had ? [top, branch] : ['-b', branch, top, 'HEAD'])])
    const inside = folder.slice(root.length)
    return { path: join(top, inside), top, branch, repo: root }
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
    if (branch) {
      await git(tree.repo, ['worktree', 'add', tree.top, tree.branch])
    } else {
      const remote = (await git(tree.repo, ['remote']).catch(() => '')).split('\n').find(Boolean)
      if (remote) await git(tree.repo, ['fetch', '--quiet', remote]).catch(() => {})
      const from = (await defaultRef(tree.repo)) ?? 'HEAD'
      await git(tree.repo, ['worktree', 'add', '--no-track', '-b', tree.branch, tree.top, from])
    }
    return { path: tree.path, top: tree.top, branch: tree.branch, repo: tree.repo }
  }

  /**
   * Removes a done chat's worktree that 15.2 says is safe to (`settled`): never with `--force`, so
   * git refuses one that changed since. Its branch goes too when `branchToo` (merged). One whose
   * folder is already gone is pruned.
   */
  async tidy(tree: ChatWorktree, gone: boolean, branchToo: boolean): Promise<void> {
    if (gone) await git(tree.repo, ['worktree', 'prune'])
    else await git(tree.repo, ['worktree', 'remove', tree.top])
    // `-D`: a squash merge leaves it looking unmerged to git, and `settled` checked it merged.
    if (branchToo) await git(tree.repo, ['branch', '-D', tree.branch])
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
    await git(from.repo, ['worktree', 'add', '-b', branch, top, from.branch])
    const made = { path: join(top, from.path.slice(from.top.length)), top, branch, repo: from.repo }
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
      const changed = (await git(worktree.top, ['status', '--porcelain'])).trim()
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

/** `remove` refused: the worktree has changes not committed. */
class UncommittedChanges extends Error {}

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
    return (await run('git', args, { cwd, timeout: 30_000, maxBuffer: 64 * 1024 * 1024, ...(env && { env }) })).stdout
  } catch (error) {
    const said = (error as { stderr?: string }).stderr?.trim()
    throw new Error(said ? `git ${args[0]}: ${said.split('\n').at(-1)}` : `git ${args[0]} failed.`, { cause: error })
  }
}
