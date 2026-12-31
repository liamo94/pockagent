import type { BranchDetails, BranchDetailsList } from '@shared/branch-list'
import { ghProblemLine, type GhAnswer } from '@shared/settled'
import type { WorktreeMaker } from '@shared/worktree-list'
import type { BranchPullRequest, RepoPullRequest, RepoPullRequests } from './github'
import { mapLimited, runGit as git } from './run-git'
import { defaultRef, defaultRefs } from './settled'
import { makerOf, parseWorktreeList } from './worktree-list'

/**
 * Every branch in one place (15.4b): for each of a repo's branches, who made it, its last commit,
 * how far from the default branch, its pull request, whether it merged and what deleting it would
 * lose. One `gh` call for the whole repo's pull requests, not one a branch; that list has only the
 * newest REPO_PR_LIMIT, so a branch picked that it has nothing for is asked about on its own (Review
 * 1). Delete branch and Delete on GitHub look again just before, and refuse what changed since it
 * was shown.
 */

export interface BranchDeps {
  /** pockagent's own worktrees folder, to say who made a branch checked out in one. */
  ownDir: string
  home: string
  /** The repo's pull requests (`repoPullRequests`), or null without `gh`. */
  pullRequests?(repo: string): Promise<GhAnswer<RepoPullRequests> | null>
  /**
   * The open pull requests into or from `branch`, asked now (`openPullRequestsOn`), or null without
   * `gh`. Delete on GitHub goes ahead only on an answer, and only an empty one.
   */
  openPullRequests?(repo: string, branch: string): Promise<GhAnswer<number[]> | null>
  /**
   * The pull requests from `branch` alone (`branchPullRequests`), or null without `gh`: for a branch
   * the repo's list, cut short, has nothing for.
   */
  branchPullRequests?(repo: string, branch: string): Promise<GhAnswer<BranchPullRequest[]> | null>
}

/** The repo's pull requests as `deps` has them, and whether the list was cut short. */
async function repoList(repo: string, deps: BranchDeps) {
  const answer = (await deps.pullRequests?.(repo).catch(() => null)) ?? null
  return { answer, prs: answer?.ok ? answer.value.prs : [], cut: !!answer?.ok && answer.value.cut }
}

/**
 * The pull requests from `branch`: the repo list's, or, when that was cut short and has none from
 * it that merged, GitHub's answer about it alone. An old merged branch then counts as merged, as
 * tidy says, and so does a reused name whose newer closed pull request is listed while its older
 * merged one fell off the list (Review 1b).
 */
async function pullRequestsFrom(
  repo: string,
  branch: string,
  list: { prs: RepoPullRequest[]; cut: boolean },
  deps: BranchDeps,
): Promise<BranchPullRequest[]> {
  const mine = list.prs.filter((p) => p.branch === branch)
  if (mine.some((p) => p.state === 'MERGED') || !list.cut || !deps.branchPullRequests) return mine
  const answer = await deps.branchPullRequests(repo, branch).catch(() => null)
  return answer?.ok ? answer.value : mine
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
 * as it names them. Null outside a repo. With `one` (a name as listed), only that branch's, asking
 * GitHub about it alone when the repo's list was cut short and has nothing from it that merged.
 */
export async function branchDetails(folder: string, deps: BranchDeps, one?: string): Promise<BranchDetailsList | null> {
  return (await detailsWithPullRequests(folder, deps, one))?.list ?? null
}

/**
 * `branchDetails`, with the pull requests each branch's details came from, keyed by its name as
 * listed: Delete on GitHub judges the remote tip by them rather than asking GitHub again (#585).
 */
async function detailsWithPullRequests(
  folder: string,
  deps: BranchDeps,
  one?: string,
): Promise<{ list: BranchDetailsList; prs: Map<string, BranchPullRequest[]> } | null> {
  const root = await git(folder, ['rev-parse', '--show-toplevel']).catch(() => null)
  if (!root) return null
  const listed = parseWorktreeList(await git(root, ['worktree', 'list', '--porcelain']).catch(() => ''))
  const repo = listed[0]?.path ?? root
  const [{ base, trunks }, remote] = await Promise.all([defaultRefs(repo), mainRemote(repo)])
  const [refs, mergedOut, list] = await Promise.all([
    readRefs(root, base),
    base ? git(root, ['for-each-ref', `--merged=${base}`, '--format=%(refname)', 'refs/heads', 'refs/remotes']) : '',
    repoList(repo, deps),
  ])
  const { answer, prs } = list
  const inBase = new Set(mergedOut.split('\n').filter(Boolean))
  const local = new Set(refs.filter((r) => r.ref.startsWith('refs/heads/')).map((r) => r.ref.slice(11)))

  const wanted = one ? refs.filter((r) => nameOf(r.ref) === one) : refs
  const from = new Map<string, BranchPullRequest[]>()
  const details = await mapLimited(wanted, 4, async (r): Promise<BranchDetails | null> => {
    const isLocal = r.ref.startsWith('refs/heads/')
    const name = nameOf(r.ref)
    const branch = isLocal ? name : name.slice(name.indexOf('/') + 1)
    // A remote branch you have locally is the local one's copy, listed with it.
    if (!isLocal && local.has(branch)) return null
    const mine = one ? await pullRequestsFrom(repo, branch, list, deps) : prs.filter((p) => p.branch === branch)
    from.set(name, mine)
    const pr = mine.find((p) => p.state === 'OPEN') ?? mine[0] ?? null
    let merged: BranchDetails['merged'] = null
    for (const p of mine.filter((p) => p.state === 'MERGED'))
      if (await within(repo, r.tip, p.head)) {
        merged = { pr: p.number }
        break
      }
    if (!merged && inBase.has(r.ref)) merged = 'in-base'
    // Every default candidate stays, not only the one judged against: `main` in a repo whose
    // default is `develop` (review of #628).
    const isTrunk = trunks.has(branch) && (isLocal || name === `${remote}/${branch}`)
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
      maker: makerOfCheckout(worktree && worktree !== repo ? worktree : null, branch, deps),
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
    list: {
      details: details.filter((d): d is BranchDetails => !!d),
      github: answer && !answer.ok ? answer.problem : null,
      cut: list.cut,
    },
    prs: from,
  }
}

/** A branch's name as `listBranches` gives it: `feature`, or `origin/feature` for a remote one. */
const nameOf = (ref: string): string =>
  ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : ref.slice('refs/remotes/'.length)

/**
 * Who made `branch`, checked out in the worktree `tree` (null for none, or the repo's own): the
 * tool whose worktree it's in, else its name's prefix, else nothing, rather than guess "you". In
 * pockagent's own worktrees, though, pockagent names its branches `pockagent/…`: another name there
 * is one you gave it with Switch branch… or New branch, or a chat took on your word, so it's yours
 * (Review 3 of Phase 15), or the tool its prefix says.
 */
const makerOfCheckout = (tree: string | null, branch: string, deps: BranchDeps): WorktreeMaker | null => {
  const maker = tree ? makerOf(tree, deps.ownDir, deps.home) : 'other'
  if (maker === 'pockagent') return makerOfBranch(branch) ?? 'other'
  return (maker === 'other' ? null : maker) ?? makerOfBranch(branch)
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
  const list = await branchDetails(folder, deps, name)
  const d = list?.details.find((b) => !b.remote && b.name === name)
  if (!list || !d) throw new Error(`${name} isn’t there any more.`)
  if (d.tip !== tip) throw new Error(`${name} has moved on since. Look at it again.`)
  if (d.trunk) throw new Error(`${name} is the default branch, which stays.`)
  if (d.worktree) throw new Error(`${name} is checked out in ${d.worktree}.`)
  if (!d.merged && d.only !== 0 && !anyway) throw new Error(`${name} has commits no other branch has.`)
  // Asking GitHub about it alone took seconds after its tip was read: a commit since isn't judged.
  const now = await git(folder, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`]).catch(() => null)
  if (now !== tip) throw new Error(`${name} has moved on since. Look at it again.`)
  await git(folder, ['branch', '-D', name])
}

/**
 * Deletes `name`'s copy on the remote (Delete on GitHub), only once its work is merged: the remote
 * branch's tip is in the default branch, or in a pull request GitHub merged. Never the default
 * branch, or one with an open pull request into it or from it, which GitHub would close: GitHub is
 * asked about this branch just before, and with no answer (gh signed out, offline) nothing is
 * deleted. The push is leased to the tip it checked, so a push since makes it fail rather than lose
 * that.
 */
export async function deleteRemoteBranch(folder: string, name: string, deps: BranchDeps): Promise<string> {
  const found = await detailsWithPullRequests(folder, deps, name)
  const d = found?.list.details.find((b) => b.name === name)
  if (!found || !d?.onRemote) throw new Error(`${name} isn’t on the remote.`)
  const remoteName = d.onRemote
  const remote = remoteName.slice(0, remoteName.indexOf('/'))
  const branch = remoteName.slice(remote.length + 1)
  const root = await git(folder, ['rev-parse', '--show-toplevel'])
  const tip = await git(root, ['rev-parse', '--verify', '--quiet', `refs/remotes/${remoteName}`])
  if (d.trunk) throw new Error(`${branch} is the default branch, which stays.`)
  if (d.under.length) throw new Error(`#${d.under.join(', #')} go into ${branch}: GitHub would close them.`)
  const open = (await deps.openPullRequests?.(root, branch).catch(() => null)) ?? null
  if (!open?.ok)
    throw new Error(
      `${open ? ghProblemLine[open.problem] : ghProblemLine['no-gh']}, so pockagent can’t tell whether a pull request still needs ${branch}.`,
    )
  if (open.value.length)
    throw new Error(
      `#${open.value.join(', #')} ${open.value.length === 1 ? 'needs' : 'need'} ${branch}: GitHub would close ${open.value.length === 1 ? 'it' : 'them'}.`,
    )
  const base = await defaultRef(root)
  // GitHub's answer branchDetails had, about the branch alone if it asked: not asked twice (#585).
  const merged = (found.prs.get(name) ?? []).filter((p) => p.state === 'MERGED')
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
  const prs = answer?.ok ? answer.value.prs.filter((p) => p.state === 'MERGED') : []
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
