import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import type { ChatWorktree } from '@shared/types'
import { repoRootOf } from '../ai/harness/trust'

const run = promisify(execFile)

/**
 * A chat's own worktree: a second checkout of the folder's git repo, on a branch of its own, so a
 * harness working there doesn't touch the files another chat (or you) are changing in the folder.
 * The worktrees share the repo's history, so a commit on one branch is there to merge into another.
 * pockagent keeps them in its data folder, one folder per chat, and removes one only when you say.
 */
export class Worktrees {
  constructor(private readonly dir: string) {}

  /** Whether `path` is in one of these worktrees (or where one was). */
  holds(path: string): boolean {
    return path.startsWith(`${this.dir}/`)
  }

  /** Whether `folder` is in a git repo, so it can have a worktree. */
  canHave(folder: string): boolean {
    return repoRootOf(folder) !== null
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
    // Its changes, new files too, as a tree made with an index of its own, so `from`'s isn't touched.
    const scratch = await mkdtemp(join(tmpdir(), 'pockagent-fork-'))
    try {
      const env = { ...process.env, GIT_INDEX_FILE: join(scratch, 'index') }
      await git(from.top, ['read-tree', 'HEAD'], env)
      await git(from.top, ['add', '-A'], env)
      const tree = (await git(from.top, ['write-tree'], env)).trim()
      const patch = await git(from.top, ['diff', '--binary', 'HEAD', tree])
      if (patch) {
        await writeFile(join(scratch, 'changes.patch'), patch)
        await git(top, ['apply', '--binary', join(scratch, 'changes.patch')])
      }
    } finally {
      await rm(scratch, { recursive: true, force: true })
    }
    return { path: join(top, from.path.slice(from.top.length)), top, branch, repo: from.repo }
  }

  /**
   * Removes a worktree. Its branch stays, with every commit on it. One with changes not committed is
   * refused, saying so, unless `force`.
   */
  async remove(worktree: ChatWorktree, force = false): Promise<void> {
    if (!force) {
      const changed = (await git(worktree.top, ['status', '--porcelain'])).trim()
      if (changed) {
        const files = changed.split('\n').length
        throw new Error(`Its worktree has ${files} changed ${files === 1 ? 'file' : 'files'} not committed.`)
      }
    }
    await git(worktree.repo, ['worktree', 'remove', ...(force ? ['--force'] : []), worktree.top])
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
