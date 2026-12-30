import { lstat } from 'node:fs/promises'
import { keptLines, type GhAnswer } from '@shared/settled'
import type { ChatWorktree } from '@shared/types'
import { cleanUpList, type WorktreeEntry, type WorktreeMaker } from '@shared/worktree-list'
import type { BranchPullRequest } from './github'
import { mapLimited, runGit as git } from './run-git'
import { defaultRef, settled, touchedSince } from './settled'
import { removeJudged } from './worktrees'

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
  /**
   * That chat's worktree as it saved it: its `readyAt` says which ignored files its setup made, so
   * this list and tidying (15.3) judge it alike.
   */
  chatTree?(top: string): Pick<ChatWorktree, 'readyAt' | 'branch' | 'borrowed'> | null
  /**
   * Why a chat still needs the worktree at `top`, if one does: one replying there, or one not done
   * linked to a folder in it. Remove and Clean up leave it.
   */
  usedBy?(top: string): string | null
  /** Runs a removal with `ensure` waiting for it (`Worktrees.whileRemoving`). */
  whileRemoving?<T>(top: string, remove: () => Promise<T>): Promise<T>
  /** Called once the repo is known, so GitHub's list can be on its way while git is read. */
  warm?(repo: string): void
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
  return listSome(folder, deps, () => true)
}

/**
 * The worktrees of `folder`'s repo that `wanted` picks, with the repo's own checkout first whatever
 * it says: removing one judges only that one, not all 40 (about 9 s on pockagent's own repo).
 */
async function listSome(
  folder: string,
  deps: ListDeps,
  wanted: (path: string) => boolean,
): Promise<WorktreeEntry[] | null> {
  const text = await git(folder, ['worktree', 'list', '--porcelain']).catch(() => null)
  if (text === null) return null
  const listed = parseWorktreeList(text)
  const repo = listed[0]?.path
  if (!repo) return null
  deps.warm?.(repo)
  const base = await defaultRef(repo)
  const now = deps.now?.() ?? Date.now()
  const some = listed.filter((item, i) => i === 0 || wanted(item.path))
  return mapLimited(some, 4, (item, i) => entryOf(item, i === 0, repo, base, now, deps))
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
  // A chat's own worktree is judged as tidying judges it: by the chat's branch, with HEAD wherever it
  // is, so Worktrees… and Mark done say the same when an agent switched branches in it.
  const own = main ? null : deps.chatTree?.(item.path)
  const branch = own?.branch ?? item.branch
  const entry: WorktreeEntry = {
    path: item.path,
    branch: item.branch,
    branchJudged: main ? item.branch : branch,
    main,
    maker: main ? 'other' : makerOf(item.path, deps.ownDir, deps.home),
    chatId: deps.chatOf(item.path),
    commit: hash ? { hash: hash.slice(0, 7), subject: subject ?? '', at: Number(at) * 1000 } : null,
    ahead: ahead ?? null,
    behind: behind ?? null,
    settled: null,
    busy: false,
    // The project's own checkout is never removed, so nothing needs saying about who uses it.
    usedBy: main ? null : (deps.usedBy?.(item.path) ?? null),
  }
  if (main) return entry
  const tree = { top: item.path, branch: branch ?? '', repo, readyAt: own?.readyAt, borrowed: own?.borrowed }
  let answer = await settled(tree)
  if (branch && deps.pullRequests && !(answer.removable && answer.branchDeletable)) {
    const prs = await deps.pullRequests(repo, branch).catch(() => null)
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
 * there, or, with `force`, anyway (Remove anyway), but only if what would go is still what it said
 * (`shown`, its `keptLines`): a file changed since was never offered. Its branch goes too once
 * merged. Never the repo's own checkout, nor one a chat is replying in or linked to. One whose
 * folder was deleted by hand is pruned.
 */
export async function removeWorktreeAt(
  folder: string,
  path: string,
  deps: ListDeps,
  force = false,
  shown?: string,
): Promise<Removed> {
  const remove = async (): Promise<Removed> => {
    const entries = await listSome(folder, deps, (p) => p === path)
    const entry = entries?.find((e) => e.path === path)
    if (!entries || !entry) throw new Error('That worktree isn’t there any more.')
    if (entry.main) throw new Error('That’s the project’s own checkout, which stays.')
    if (force && shown !== undefined && entry.settled && keptLines(entry.settled) !== shown)
      throw new Error(`It changed since: ${keptLines(entry.settled) || 'nothing is only there now'}. Look again.`)
    return removeEntry(entries[0]!.path, entry, force)
  }
  return deps.whileRemoving ? deps.whileRemoving(path, remove) : remove()
}

async function removeEntry(repo: string, entry: WorktreeEntry, force: boolean): Promise<Removed> {
  const s = entry.settled!
  if (entry.usedBy) throw new Error(`${entry.usedBy}, so it stays.`)
  if (!s.removable && !force) throw new Error(`It has work only there: ${keptLines(s)}.`)
  const { branchDeleted } = await removeJudged({ repo, top: entry.path, branch: entry.branchJudged }, s, force)
  return { path: entry.path, branch: entry.branchJudged, branchDeleted }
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
  const removed: Removed[] = []
  const skipped: string[] = []
  for (const path of paths) {
    // Each judged just before it goes, inside the removal, so a reply starting meanwhile waits.
    const one = async (): Promise<Removed | null> => {
      const entries = (await listSome(folder, deps, (p) => p === path)) ?? []
      const entry = cleanUpList(entries, true).find((e) => e.path === path)
      return entry ? removeEntry(entries[0]!.path, entry, false) : null
    }
    const done = await (deps.whileRemoving ? deps.whileRemoving(path, one) : one()).catch(() => null)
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
