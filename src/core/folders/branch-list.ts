import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { BranchDetails, BranchDetailsList } from '@shared/branch-list'
import type { GhAnswer } from '@shared/settled'
import type { WorktreeMaker } from '@shared/worktree-list'
import type { RepoPullRequest } from './github'
import { defaultRef } from './settled'
import { makerOf, parseWorktreeList } from './worktree-list'

const run = promisify(execFile)

/**
 * Every branch in one place (15.4b): for each of a repo's branches, who made it, its last commit,
 * how far from the default branch, its pull request, whether it merged and what deleting it would
 * lose. One `gh` call for the whole repo's pull requests, not one a branch. Delete branch and
 * Delete on GitHub look again just before, and refuse what changed since it was shown.
 */

export interface BranchDeps {
  /** pockagent's own worktrees folder, to say who made a branch checked out in one. */
  ownDir: string
  home: string
  /** The repo's pull requests (`repoPullRequests`), or null without `gh`. */
  pullRequests?(repo: string): Promise<GhAnswer<RepoPullRequest[]> | null>
}

/** Who made a branch from its name, as each tool names them, when no worktree says. */
export function makerOfBranch(name: string): WorktreeMaker | null {
  if (name.startsWith('pockagent/')) return 'pockagent'
  if (name.startsWith('t3/') || name.startsWith('t3code/')) return 't3'
  if (name.startsWith('codex/')) return 'codex'
  if (name.startsWith('claude/')) return 'claude-code'
  return null
}

const FIELD = '\x1f'
const FIELDS = ['%(refname)', '%(objectname)', '%(committerdate:unix)', '%(worktreepath)', '%(contents:subject)']

interface Ref {
  ref: string
  tip: string
  at: number
  worktree: string | null
  subject: string
  ahead: number | null
  behind: number | null
}

/** The repo's branches and remote branches, with ahead and behind `base` when git can count them. */
async function readRefs(root: string, base: string | null): Promise<Ref[]> {
  const read = (counts: boolean) =>
    git(root, [
      'for-each-ref',
      `--format=${[...FIELDS, ...(counts && base ? [`%(ahead-behind:${base})`] : [])].join('%1f')}`,
      'refs/heads',
      'refs/remotes',
    ])
  // `ahead-behind` is git 2.41's: an older git lists them without.
  const out = await read(true).catch(() => read(false))
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [ref, tip, at, worktree, subject, counts] = line.split(FIELD) as [
        string,
        string,
        string,
        string,
        string,
        string?,
      ]
      const [ahead, behind] = counts ? counts.split(' ').map(Number) : [null, null]
      return {
        ref,
        tip,
        at: Number(at) * 1000,
        worktree: worktree || null,
        subject,
        ahead: ahead ?? null,
        behind: behind ?? null,
      }
    })
    .filter((r) => !r.ref.endsWith('/HEAD'))
}

/** The repo's remote that pull requests go to: `origin`, else the first. */
async function mainRemote(root: string): Promise<string | null> {
  const remotes = (await git(root, ['remote']).catch(() => '')).split('\n').filter(Boolean)
  return remotes.includes('origin') ? 'origin' : (remotes[0] ?? null)
}

/**
 * The details for the branches `listBranches` gives (local ones, and ones only on a remote), keyed
 * as it names them. Null outside a repo.
 */
export async function branchDetails(folder: string, deps: BranchDeps): Promise<BranchDetailsList | null> {
  const root = await git(folder, ['rev-parse', '--show-toplevel']).catch(() => null)
  if (!root) return null
  const listed = parseWorktreeList(await git(root, ['worktree', 'list', '--porcelain']).catch(() => ''))
  const repo = listed[0]?.path ?? root
  const [base, remote] = await Promise.all([defaultRef(repo), mainRemote(repo)])
  const [refs, mergedOut, answer] = await Promise.all([
    readRefs(root, base),
    base ? git(root, ['for-each-ref', `--merged=${base}`, '--format=%(refname)', 'refs/heads', 'refs/remotes']) : '',
    deps.pullRequests?.(repo).catch(() => null) ?? Promise.resolve(null),
  ])
  const inBase = new Set(mergedOut.split('\n').filter(Boolean))
  const prs = answer?.ok ? answer.value : []
  const trunk = base ? base.replace(/^refs\/(heads|remotes)\//, '') : null
  const trunkName = trunk ? trunk.slice(trunk.indexOf('/') + 1) : null
  const local = new Set(refs.filter((r) => r.ref.startsWith('refs/heads/')).map((r) => r.ref.slice(11)))

  const details = await mapLimited(refs, 4, async (r): Promise<BranchDetails | null> => {
    const isLocal = r.ref.startsWith('refs/heads/')
    const name = isLocal ? r.ref.slice('refs/heads/'.length) : r.ref.slice('refs/remotes/'.length)
    const branch = isLocal ? name : name.slice(name.indexOf('/') + 1)
    // A remote branch you have locally is the local one's copy, listed with it.
    if (!isLocal && local.has(branch)) return null
    const mine = prs.filter((p) => p.branch === branch)
    const pr = mine.find((p) => p.state === 'OPEN') ?? mine[0] ?? null
    let merged: BranchDetails['merged'] = null
    for (const p of mine.filter((p) => p.state === 'MERGED'))
      if (await within(repo, r.tip, p.head)) {
        merged = { pr: p.number }
        break
      }
    if (!merged && inBase.has(r.ref)) merged = 'in-base'
    const isTrunk = isLocal ? branch === trunkName : name === trunk
    const onRemote = isLocal
      ? remote && refs.some((x) => x.ref === `refs/remotes/${remote}/${branch}`)
        ? `${remote}/${branch}`
        : null
      : name
    const only =
      merged || isTrunk || !isLocal
        ? 0
        : await git(root, [
            'rev-list',
            '--count',
            r.tip,
            '--not',
            '--remotes',
            `--exclude=${branch}`,
            '--branches',
          ]).then(Number, () => null)
    const worktree = isLocal && r.worktree ? r.worktree : null
    return {
      name,
      remote: !isLocal,
      tip: r.tip,
      maker: (worktree && worktree !== repo ? makerOfTree(worktree, deps) : null) ?? makerOfBranch(branch),
      worktree,
      commit: { hash: r.tip.slice(0, 7), subject: r.subject, at: r.at },
      ahead: r.ahead,
      behind: r.behind,
      pr: pr && { number: pr.number, state: pr.state, url: pr.url },
      merged,
      only,
      onRemote,
      trunk: isTrunk,
      under: prs.filter((p) => p.state === 'OPEN' && p.base === branch).map((p) => p.number),
    }
  })
  return {
    details: details.filter((d): d is BranchDetails => !!d),
    github: answer && !answer.ok ? answer.problem : null,
  }
}

const makerOfTree = (path: string, deps: BranchDeps): WorktreeMaker | null => {
  const maker = makerOf(path, deps.ownDir, deps.home)
  return maker === 'other' ? null : maker
}

/** The commits deleting `name` would lose, newest first, at most `limit` of them, and how many in all. */
export async function commitsOnlyOn(
  folder: string,
  name: string,
  limit = 20,
): Promise<{ total: number; commits: { hash: string; subject: string; at: number }[] }> {
  const args = ['--not', '--remotes', `--exclude=${name}`, '--branches']
  const ref = `refs/heads/${name}`
  const [total, log] = await Promise.all([
    git(folder, ['rev-list', '--count', ref, ...args]),
    git(folder, ['log', `--max-count=${limit}`, '--format=%H%x1f%s%x1f%ct', ref, ...args]),
  ])
  return {
    total: Number(total),
    commits: log
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [hash, subject, at] = line.split(FIELD) as [string, string, string]
        return { hash: hash.slice(0, 7), subject, at: Number(at) * 1000 }
      }),
  }
}

/**
 * Deletes the local branch `name`, looked at again first: not if it moved from `tip` since it was
 * shown, is checked out, is the default branch, or has commits nothing else has, unless `anyway`
 * (after they were shown). `-D`: a squash merge looks unmerged to git, and this checked.
 */
export async function deleteBranch(
  folder: string,
  name: string,
  tip: string,
  deps: BranchDeps,
  anyway = false,
): Promise<void> {
  const list = await branchDetails(folder, deps)
  const d = list?.details.find((b) => !b.remote && b.name === name)
  if (!list || !d) throw new Error(`${name} isn’t there any more.`)
  if (d.tip !== tip) throw new Error(`${name} has moved on since. Look at it again.`)
  if (d.trunk) throw new Error(`${name} is the default branch, which stays.`)
  if (d.worktree) throw new Error(`${name} is checked out in ${d.worktree}.`)
  if (!d.merged && d.only !== 0 && !anyway) throw new Error(`${name} has commits no other branch has.`)
  await git(folder, ['branch', '-D', name])
}

/**
 * Deletes `name`'s copy on the remote (Delete on GitHub), only once its work is merged: the remote
 * branch's tip is in the default branch, or in a pull request GitHub merged. Never the default
 * branch, or one with an open pull request into it, which GitHub would close. The push is leased
 * to the tip it checked, so a push since makes it fail rather than lose that.
 */
export async function deleteRemoteBranch(folder: string, name: string, deps: BranchDeps): Promise<string> {
  const list = await branchDetails(folder, deps)
  const d = list?.details.find((b) => b.name === name)
  if (!list || !d?.onRemote) throw new Error(`${name} isn’t on the remote.`)
  const remoteName = d.onRemote
  const remote = remoteName.slice(0, remoteName.indexOf('/'))
  const branch = remoteName.slice(remote.length + 1)
  const root = await git(folder, ['rev-parse', '--show-toplevel'])
  const tip = await git(root, ['rev-parse', '--verify', '--quiet', `refs/remotes/${remoteName}`])
  if (d.trunk) throw new Error(`${branch} is the default branch, which stays.`)
  if (d.under.length) throw new Error(`#${d.under.join(', #')} go into ${branch}: GitHub would close them.`)
  const base = await defaultRef(root)
  const answer = await deps.pullRequests?.(root).catch(() => null)
  const merged = answer?.ok ? answer.value.filter((p) => p.branch === branch && p.state === 'MERGED') : []
  let ok = !!base && (await within(root, tip, base))
  for (const p of merged) if (!ok) ok = await within(root, tip, p.head)
  if (!ok) throw new Error(`${remoteName} has commits that haven’t merged.`)
  await git(
    root,
    ['push', '--quiet', `--force-with-lease=refs/heads/${branch}:${tip}`, '--delete', remote, branch],
    120_000,
  )
  return remoteName
}

/**
 * How many worktrees the repo has besides its own checkout, and how many of their branches have
 * merged (15.4b, the folder chip's tooltip): in the default branch, or by a pull request.
 */
export async function worktreeCount(
  folder: string,
  deps: Pick<BranchDeps, 'pullRequests'>,
): Promise<{ worktrees: number; merged: number } | null> {
  const text = await git(folder, ['worktree', 'list', '--porcelain']).catch(() => null)
  if (text === null) return null
  const [main, ...rest] = parseWorktreeList(text)
  if (!main) return null
  if (!rest.length) return { worktrees: 0, merged: 0 }
  const base = await defaultRef(main.path)
  const answer = await deps.pullRequests?.(main.path).catch(() => null)
  const prs = answer?.ok ? answer.value.filter((p) => p.state === 'MERGED') : []
  let merged = 0
  for (const tree of rest) {
    if (!tree.head) continue
    let done = !!base && (await within(main.path, tree.head, base))
    for (const p of prs) if (!done && p.branch === tree.branch) done = await within(main.path, tree.head, p.head)
    if (done) merged++
  }
  return { worktrees: rest.length, merged }
}

/** Whether `tip` is `to` or before it. */
const within = (repo: string, tip: string, to: string): Promise<boolean> =>
  tip === to
    ? Promise.resolve(true)
    : git(repo, ['merge-base', '--is-ancestor', tip, to]).then(
        () => true,
        () => false,
      )

/** `map` with at most `limit` at once, in order. */
async function mapLimited<T, R>(items: T[], limit: number, map: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++
      out[i] = await map(items[i]!)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

async function git(cwd: string, args: string[], timeout = 30_000): Promise<string> {
  try {
    const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' }
    return (
      await run('git', ['-c', 'core.fsmonitor=false', ...args], { cwd, timeout, env, maxBuffer: 16 * 1024 * 1024 })
    ).stdout.trim()
  } catch (error) {
    const said = (error as { stderr?: string }).stderr?.trim()
    const line = said?.split('\n').find((l) => /^(error|fatal):/.test(l)) ?? said?.split('\n').at(-1)
    throw new Error(line ? `git ${args[0]}: ${line.replace(/^(error|fatal):\s*/, '')}` : `git ${args[0]} failed.`, {
      cause: error,
    })
  }
}
