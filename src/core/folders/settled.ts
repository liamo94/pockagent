import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { githubRepo } from '@shared/github'
import type { GhAnswer, Kept, Settled } from '@shared/settled'
import type { ChatWorktree } from '@shared/types'
import { githubDefaultBranch } from './default-branch'
import type { BranchPullRequest } from './github'
import { runGit as git } from './run-git'

/**
 * What's safe to remove (15.2): whether a chat's worktree can go without losing anything, and its
 * branch with it. A worktree is a second checkout sharing one repository, so what removing one can
 * lose is what isn't in a commit some remote, or another branch, has: changes not committed, a stash
 * made there, a rebase stopped part-way, and ignored files, which `git worktree remove` deletes
 * without asking. Mark done, Clean up merged and the Worktrees… list all ask this, and nothing here
 * removes anything.
 */

/**
 * Ignored folders and files that a build or an install makes again, so changing them loses nothing:
 * a worktree where an agent ran `pnpm add` isn't kept for its `node_modules`.
 */
const REMADE = new Set([
  'node_modules',
  '.pnpm-store',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.turbo',
  '.vite',
  '.cache',
  '.parcel-cache',
  '.eslintcache',
  'coverage',
  'target',
  '.venv',
  'venv',
  '__pycache__',
  '.pytest_cache',
  '.mypy_cache',
  '.ruff_cache',
  '.gradle',
  '.DS_Store',
])
const remade = (path: string): boolean =>
  path
    .split('/')
    .filter(Boolean)
    .some((part) => REMADE.has(part) || part.endsWith('.tsbuildinfo') || part.endsWith('.log'))

/** How many files an ignored folder is looked through before it counts as changed, to be safe. */
const WALK_LIMIT = 5_000

/**
 * Whether `tree` (a chat's worktree) and its branch can go. `pullRequests` are the branch's, from
 * `branchPullRequests`: a squash or rebase merge leaves the branch looking unmerged to git, so only
 * GitHub can say its work merged. Left out, or with no answer, merged is judged by git alone.
 */
export async function settled(
  tree: Pick<ChatWorktree, 'top' | 'branch' | 'repo' | 'readyAt' | 'borrowed'>,
  pullRequests?: GhAnswer<BranchPullRequest[]>,
): Promise<Settled> {
  const kept: Kept[] = []
  const github = pullRequests && !pullRequests.ok ? pullRequests.problem : null
  const gone = !(await lstat(tree.top).catch(() => null))
  const unknown = (error: unknown) =>
    kept.push({ kind: 'unknown', why: error instanceof Error ? error.message : String(error) })

  // The commits that matter: where the worktree is now, and the chat's branch, if they differ.
  const head = gone ? null : await git(tree.top, ['rev-parse', '--verify', '--quiet', 'HEAD']).catch(() => null)
  const branchTip = await git(tree.repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${tree.branch}`]).catch(
    () => null,
  )
  const tips = [...new Set([head, branchTip].filter((tip): tip is string => !!tip))]
  const at = { head, branch: branchTip }
  // An agent may have switched to a branch of its own there (Review 1b): its commits and stashes are
  // the worktree's work too, though removing the worktree keeps that branch.
  const headBranch = gone ? null : await git(tree.top, ['symbolic-ref', '--quiet', '--short', 'HEAD']).catch(() => null)
  const branches = [...new Set([tree.branch, headBranch].filter((b): b is string => !!b))]

  const { base, trunks } = await defaultRefs(tree.repo)
  let merged: Settled['merged'] = null
  if (tips.length) {
    const prs = pullRequests?.ok ? pullRequests.value : []
    for (const pr of prs.filter((pr) => pr.state === 'MERGED')) {
      if (await allWithin(tree.repo, tips, pr.head)) {
        merged = { pr: pr.number }
        break
      }
    }
    if (!merged && base && (await allWithin(tree.repo, tips, base))) merged = 'in-base'
  }

  let pushed = !!merged
  if (!merged && tips.length) {
    try {
      pushed = (await Promise.all(tips.map((tip) => onRemote(tree.repo, tip)))).every(Boolean)
      // Commits on no remote branch and no other local one: removing the worktree keeps its
      // branch, but a worktree tidied away with work only there is a loose end you can't see.
      const only = Number(
        await git(tree.repo, [
          'rev-list',
          '--count',
          ...tips,
          '--not',
          '--remotes',
          ...branches.map((b) => `--exclude=${b}`),
          '--branches',
        ]),
      )
      if (only) kept.push({ kind: 'commits', commits: only })
    } catch (error) {
      unknown(error)
    }
  }

  if (!gone) {
    try {
      // New files said whatever `status.showUntrackedFiles` is set to: `no` would hide them.
      const files = changedFiles(await git(tree.top, ['status', '--porcelain', '-z', '--untracked-files=normal']))
      if (files) kept.push({ kind: 'changes', files })
      const stopped = await stoppedPartWay(tree.top)
      if (stopped) kept.push({ kind: 'stopped', what: stopped })
    } catch (error) {
      unknown(error)
    }
  }

  const stashes = await stashesOn(tree.repo, branches).catch((error: unknown) => (unknown(error), 0))
  if (stashes) kept.push({ kind: 'stash', stashes })

  if (!gone) {
    try {
      // `git worktree remove` refuses one with submodules checked out, and can't be made to safely.
      // Asked only where there can be some: `git submodule` takes a while.
      const hasModules = !!(await lstat(join(tree.top, '.gitmodules')).catch(() => null))
      const modules = hasModules ? await git(tree.top, ['submodule', 'status']).catch(() => '') : ''
      if (modules.split('\n').some((line) => line && !line.startsWith('-'))) kept.push({ kind: 'submodules' })
      const ignored = await changedIgnored(tree)
      if (ignored.length) kept.push({ kind: 'ignored', paths: ignored })
    } catch (error) {
      unknown(error)
    }
  }

  const removable = gone || kept.length === 0
  // No branch to delete when it's gone already (deleted outside pockagent): only the worktree goes.
  // A branch the chat took by its own name (15.11) was there before it: never pockagent's to delete.
  // Nor a default branch candidate (`main` in a repo whose default is `develop`), which stays.
  const branchDeletable = removable && !!merged && !!branchTip && !tree.borrowed && !trunks.has(tree.branch)
  return { merged, pushed, kept, removable, branchDeletable, github, gone, at }
}

/**
 * The merged pull request among `prs` that has every tip of `tree` in it (its worktree's HEAD and
 * its branch), or null: 15.2's "merged", without the rest of `settled`, for 15.3b's watch.
 */
export async function mergedBy(
  tree: Pick<ChatWorktree, 'top' | 'branch' | 'repo' | 'removedAt'>,
  prs: BranchPullRequest[],
): Promise<BranchPullRequest | null> {
  // A removed worktree has no HEAD of its own: its branch is the work.
  const head = tree.removedAt
    ? null
    : await git(tree.top, ['rev-parse', '--verify', '--quiet', 'HEAD']).catch(() => null)
  const branchTip = await git(tree.repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${tree.branch}`]).catch(
    () => null,
  )
  const tips = [...new Set([head, branchTip].filter((tip): tip is string => !!tip))]
  if (!tips.length) return null
  for (const pr of prs.filter((pr) => pr.state === 'MERGED')) if (await allWithin(tree.repo, tips, pr.head)) return pr
  return null
}

/**
 * The branch work merges into, as a ref: the remote's default as GitHub says it (default-branch.ts),
 * else as git last heard (`origin/HEAD`), else its `main` or `master`, else a local `main` or
 * `master`. Null with none of them.
 */
export async function defaultRef(repo: string): Promise<string | null> {
  return (await defaultRefs(repo)).base
}

/**
 * The repo's default branch candidates: `base`, the one work is judged merged into (`defaultRef`),
 * and `trunks`, the names of every candidate the repo has (GitHub's default, `origin/HEAD`'s,
 * `main`, `master`). Each of those stays, whichever is the default: a repo whose default on
 * GitHub is `develop` still has its `main`, which is merged into `develop` but no one's to delete
 * (review of #628).
 */
export async function defaultRefs(repo: string): Promise<{ base: string | null; trunks: Set<string> }> {
  const remotes = (await git(repo, ['remote']).catch(() => '')).split('\n').filter(Boolean)
  const remote = remotes.includes('origin') ? 'origin' : remotes[0]
  const github = remote ? githubRepo(await git(repo, ['remote', 'get-url', remote]).catch(() => '')) : null
  const named = github ? await githubDefaultBranch(repo, github.name) : null
  const candidates = remote
    ? [
        named && `refs/remotes/${remote}/${named}`,
        await git(repo, ['symbolic-ref', '--quiet', `refs/remotes/${remote}/HEAD`]).catch(() => ''),
        `refs/remotes/${remote}/main`,
        `refs/remotes/${remote}/master`,
      ]
    : []
  const local = [named && `refs/heads/${named}`, 'refs/heads/main', 'refs/heads/master']
  const wanted = [...new Set([...candidates, ...local].filter((ref): ref is string => !!ref))]
  // One git call for all of them: a pattern also matches refs below it, so only exact names count.
  const there = new Set(
    (await git(repo, ['for-each-ref', '--format=%(refname)', ...wanted]).catch(() => '')).split('\n'),
  )
  const found = wanted.filter((ref) => there.has(ref))
  const nameOf = (ref: string) =>
    ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : ref.slice(`refs/remotes/${remote}/`.length)
  return { base: found[0] ?? null, trunks: new Set(found.map(nameOf)) }
}

/** Whether every one of `tips` is `to` or before it. False when `to` isn't in the repo yet. */
async function allWithin(repo: string, tips: string[], to: string): Promise<boolean> {
  for (const tip of tips) {
    if (tip === to) continue
    const within = await git(repo, ['merge-base', '--is-ancestor', tip, to]).then(
      () => true,
      () => false,
    )
    if (!within) return false
  }
  return true
}

/** Whether a remote branch has `tip`: pushed, as far as the last fetch knows. */
async function onRemote(repo: string, tip: string): Promise<boolean> {
  const refs = await git(repo, ['for-each-ref', '--count=1', '--contains', tip, '--format=%(refname)', 'refs/remotes'])
  return !!refs
}

/** How many paths `git status --porcelain -z` lists, a rename's old path not counted again. */
function changedFiles(status: string): number {
  const entries = status.split('\0')
  let files = 0
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!
    if (!entry) continue
    files++
    if (entry[0] === 'R' || entry[0] === 'C') i++
  }
  return files
}

/** A rebase, merge, cherry-pick or revert stopped part-way in the worktree, waiting to go on. */
async function stoppedPartWay(top: string): Promise<Extract<Kept, { kind: 'stopped' }>['what'] | null> {
  const dir = await git(top, ['rev-parse', '--absolute-git-dir'])
  const has = async (name: string) => !!(await lstat(join(dir, name)).catch(() => null))
  if ((await has('rebase-merge')) || (await has('rebase-apply'))) return 'rebase'
  if (await has('MERGE_HEAD')) return 'merge'
  if (await has('CHERRY_PICK_HEAD')) return 'cherry-pick'
  if (await has('REVERT_HEAD')) return 'revert'
  return null
}

/**
 * The stashes made on `branches`. Stashes belong to the whole repo, but each says the branch it was
 * made on ("WIP on pockagent/abc: …", or "On pockagent/abc: message").
 */
async function stashesOn(repo: string, branches: string[]): Promise<number> {
  const list = await git(repo, ['stash', 'list', '--format=%gs'])
  const made = (line: string) => branches.some((b) => line.startsWith(`WIP on ${b}: `) || line.startsWith(`On ${b}: `))
  return list.split('\n').filter(made).length
}

/**
 * Ignored files changed since the worktree was ready, other than ones a build or install makes
 * again: an edited `.env`, a local database. What its setup copied in or made is older than that,
 * so it doesn't count. A worktree made before 15.2 counts from its `.git` file, when it was made.
 */
async function changedIgnored(tree: Pick<ChatWorktree, 'top' | 'readyAt'>): Promise<string[]> {
  const since = tree.readyAt ?? (await lstat(join(tree.top, '.git'))).mtimeMs
  // `matching`: an ignored folder is one line, not walked by git to see whether all of it is
  // (`node_modules` took 150 to 350 ms that way); a folder git doesn't ignore lists what in it is.
  const status = await git(tree.top, ['status', '--porcelain', '-z', '--ignored=matching', '--untracked-files=normal'])
  const paths = status
    .split('\0')
    .filter((entry) => entry.startsWith('!! '))
    .map((entry) => entry.slice(3))
    .filter((path) => !remade(path))
  const changed: string[] = []
  for (const path of paths) {
    if (await newerThan(join(tree.top, path), since)) changed.push(path.replace(/\/$/, ''))
  }
  return changed
}

/**
 * Whether a file in the worktree at `top` changed after `since`, other than what a build or install
 * makes again: an agent may be working there now (15.4's Clean up merged skips it).
 */
export const touchedSince = (top: string, since: number): Promise<boolean> => newerThan(top, since)

/** Whether `path`, or anything in it, was changed after `since`. Too big a folder counts as changed. */
async function newerThan(path: string, since: number): Promise<boolean> {
  const queue = [path]
  let seen = 0
  while (queue.length) {
    const next = queue.pop()!
    const info = await lstat(next).catch(() => null)
    if (!info) continue
    if (info.mtimeMs > since) return true
    if (++seen > WALK_LIMIT) return true
    if (info.isDirectory()) {
      for (const name of await readdir(next).catch(() => [])) if (!remade(name)) queue.push(join(next, name))
    }
  }
  return false
}
