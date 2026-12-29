import { execFile } from 'node:child_process'
import { lstat } from 'node:fs/promises'

import { promisify } from 'node:util'
import { keptLines, type GhAnswer } from '@shared/settled'
import { cleanUpList, type WorktreeEntry, type WorktreeMaker } from '@shared/worktree-list'
import type { BranchPullRequest } from './github'
import { defaultRef, settled, touchedSince } from './settled'

const run = promisify(execFile)

/**
 * Every worktree of a folder's repo, whoever made it (15.4): `git worktree list`, then for each its
 * latest commit, how far it is from the default branch, and 15.2's answer. GitHub is asked about a
 * branch only when git alone leaves something open, as when tidying (15.3).
 */

/** How long ago a changed file counts as someone working there now. */
export const BUSY_FOR_MS = 60 * 60_000

export interface ListDeps {
  /** pockagent's own worktrees folder, in its data folder. */
  ownDir: string
  home: string
  /** The pockagent chat whose worktree is at `top`, if any. */
  chatOf(top: string): string | null
  /** The branch's pull requests (`branchPullRequests`), or null without `gh`. */
  pullRequests?(repo: string, branch: string): Promise<GhAnswer<BranchPullRequest[]> | null>
  now?(): number
}

interface Listed {
  path: string
  head: string | null
  branch: string | null
  prunable: boolean
}

/** `git worktree list --porcelain`: blocks of `worktree`, `HEAD`, `branch` or `detached`, `prunable`. */
export function parseWorktreeList(text: string): Listed[] {
  return text
    .split(/\n\n+/)
    .map((block) => block.split('\n').filter(Boolean))
    .filter((lines) => lines[0]?.startsWith('worktree '))
    .map((lines) => {
      const value = (key: string) => lines.find((l) => l === key || l.startsWith(`${key} `))?.slice(key.length + 1)
      const branch = value('branch')
      return {
        path: value('worktree')!,
        head: value('HEAD') ?? null,
        branch: branch ? branch.replace(/^refs\/heads\//, '') : null,
        prunable: lines.some((l) => l === 'prunable' || l.startsWith('prunable ')),
      }
    })
}

/** Who made the worktree at `path`, from where each tool keeps them. */
export function makerOf(path: string, ownDir: string, home: string): WorktreeMaker {
  if (path.startsWith(`${ownDir}/`)) return 'pockagent'
  if (path.startsWith(`${home}/.t3/worktrees/`)) return 't3'
  if (path.startsWith(`${home}/.codex/worktrees/`)) return 'codex'
  if (path.includes('/.claude/worktrees/')) return 'claude-code'
  return 'other'
}

/** The worktrees of `folder`'s repo, the repo's own checkout first. Null outside git. */
export async function listWorktrees(folder: string, deps: ListDeps): Promise<WorktreeEntry[] | null> {
  const text = await git(folder, ['worktree', 'list', '--porcelain']).catch(() => null)
  if (text === null) return null
  const listed = parseWorktreeList(text)
  const repo = listed[0]?.path
  if (!repo) return null
  const base = await defaultRef(repo)
  const now = deps.now?.() ?? Date.now()
  return mapLimited(listed, 4, (item, i) => entryOf(item, i === 0, repo, base, now, deps))
}

async function entryOf(
  item: Listed,
  main: boolean,
  repo: string,
  base: string | null,
  now: number,
  deps: ListDeps,
): Promise<WorktreeEntry> {
  const there = !item.prunable && !!(await lstat(item.path).catch(() => null))
  const log = there ? await git(item.path, ['log', '-1', '--format=%H%x00%s%x00%ct']).catch(() => '') : ''
  const [hash, subject, at] = log.split('\0')
  const counts =
    base && item.head
      ? await git(repo, ['rev-list', '--left-right', '--count', `${item.head}...${base}`]).catch(() => null)
      : null
  const [ahead, behind] = counts ? counts.split(/\s+/).map(Number) : [null, null]
  const entry: WorktreeEntry = {
    path: item.path,
    branch: item.branch,
    main,
    maker: main ? 'other' : makerOf(item.path, deps.ownDir, deps.home),
    chatId: deps.chatOf(item.path),
    commit: hash ? { hash: hash.slice(0, 7), subject: subject ?? '', at: Number(at) * 1000 } : null,
    ahead: ahead ?? null,
    behind: behind ?? null,
    settled: null,
    busy: false,
  }
  if (main) return entry
  const tree = { top: item.path, branch: item.branch ?? '', repo }
  let answer = await settled(tree)
  if (item.branch && deps.pullRequests && !(answer.removable && answer.branchDeletable)) {
    const prs = await deps.pullRequests(repo, item.branch).catch(() => null)
    if (prs) answer = await settled(tree, prs)
  }
  const busy = there && entry.maker !== 'pockagent' && (await touchedSince(item.path, now - BUSY_FOR_MS))
  return { ...entry, settled: answer, busy }
}

/** What removing a worktree did, for the chat that had it, if any, and the toast. */
export interface Removed {
  path: string
  branch: string | null
  branchDeleted: boolean
}

/**
 * Removes the worktree at `path`, looked at again first: when 15.2 says nothing in it is only
 * there, or, with `force`, anyway (Remove anyway, which said what goes). Its branch goes too once
 * merged. Never the repo's own checkout. One whose folder was deleted by hand is pruned.
 */
export async function removeWorktreeAt(folder: string, path: string, deps: ListDeps, force = false): Promise<Removed> {
  const entries = await listWorktrees(folder, deps)
  const entry = entries?.find((e) => e.path === path)
  if (!entries || !entry) throw new Error('That worktree isn’t there any more.')
  if (entry.main) throw new Error('That’s the project’s own checkout, which stays.')
  return removeEntry(entries[0]!.path, entry, force)
}

async function removeEntry(repo: string, entry: WorktreeEntry, force: boolean): Promise<Removed> {
  const s = entry.settled!
  if (!s.removable && !force) throw new Error(`It has work only there: ${keptLines(s)}.`)
  if (s.gone) await git(repo, ['worktree', 'prune'])
  else await git(repo, ['worktree', 'remove', ...(force ? ['--force'] : []), entry.path])
  // `-D`: a squash merge looks unmerged to git, and `settled` checked it merged.
  const branchDeleted = !!entry.branch && s.branchDeletable
  if (branchDeleted) await git(repo, ['branch', '-D', entry.branch!])
  return { path: entry.path, branch: entry.branch, branchDeleted }
}

/**
 * Clean up merged (15.4): removes the worktrees at `paths` that Clean up would still take, each
 * looked at again just before, with their merged branches. One that changed since it was shown
 * (a file changed, a commit added) is skipped, and said.
 */
export async function cleanUpMerged(
  folder: string,
  paths: string[],
  deps: ListDeps,
): Promise<{ removed: Removed[]; skipped: string[] }> {
  const entries = (await listWorktrees(folder, deps)) ?? []
  const allowed = new Map(cleanUpList(entries, true).map((e) => [e.path, e]))
  const removed: Removed[] = []
  const skipped: string[] = []
  for (const path of paths) {
    const entry = allowed.get(path)
    const done = entry ? await removeEntry(entries[0]!.path, entry, false).catch(() => null) : null
    if (done) removed.push(done)
    else skipped.push(path)
  }
  return { removed, skipped }
}

/** Forgets worktrees whose folders were deleted by hand (`git worktree prune`). How many went. */
export async function pruneWorktrees(folder: string): Promise<number> {
  const before = parseWorktreeList(await git(folder, ['worktree', 'list', '--porcelain'])).filter((w) => w.prunable)
  if (before.length) await git(folder, ['worktree', 'prune'])
  return before.length
}

/** `map` with at most `limit` at once, in order. */
async function mapLimited<T, R>(items: T[], limit: number, map: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++
      out[i] = await map(items[i]!, i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

async function git(cwd: string, args: string[]): Promise<string> {
  return (await run('git', args, { cwd, timeout: 30_000, maxBuffer: 16 * 1024 * 1024 })).stdout.trim()
}
