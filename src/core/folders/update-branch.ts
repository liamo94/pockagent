import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { UpdateDone, UpdateResult } from '@shared/git'
import { runGit } from './run-git'

/**
 * Update branch (15.8): the branch's commits replayed on its base's latest (`git rebase`), then
 * pushed over the old ones. pockagent runs git, not the chat's agent: Codex in its default sandbox
 * can't write to a worktree's git folder, and Plan can't write at all.
 *
 * What makes it safe to do without asking each time (a separate agent tried it in scratch repos
 * first; each point is something it broke):
 * - Never the repo's default branch, nor a branch that pushes to it; never with changes not
 *   committed, or with a rebase, merge, cherry-pick, revert or bisect already under way; never a
 *   branch with merge commits of its own, which a rebase would flatten, losing how they were fixed.
 * - Never a branch someone else pushed to: when the remote has commits whose change this copy
 *   hasn't, rebasing would throw them away. An older copy of one of its own commits (rebased here,
 *   the push failed) has the same change, so it doesn't count (`--cherry-pick`).
 * - The base and the branch are fetched by explicit refspecs, so their remote-tracking refs are
 *   written whatever the repo's fetch config, and each tip is read once: the lease is the same
 *   commit the shared-branch check looked at.
 * - The push sends the rebased commit, never the branch's name (a commit the agent made since
 *   isn't pushed unseen), to the branch's upstream (not a same-named one), only if the remote is
 *   still where it was fetched (`--force-with-lease=<ref>:<tip>`, with no `+`, which would push
 *   over the lease).
 * - Only this branch moves: `--no-update-refs`, whatever `rebase.updateRefs` says, as it moved
 *   other chats' branches nobody asked about and skipped ones checked out elsewhere. Moving a whole
 *   stack is 15.10's restack.
 * - No hooks: `core.hooksPath` points nowhere, as `--no-verify` still runs `post-checkout` and
 *   `post-rewrite`, the repo's own code. Signing stays as the repo has it.
 * - Any stop (a conflict, a signing program failing, a timeout) puts everything back
 *   (`rebase --abort`); a conflict says which files (15.9 hands them to the agent instead).
 * - `hold` runs from just before the rebase until the push is done: main stops any reply in a chat
 *   working in this folder from starting meanwhile, so an agent never sees a rebase half done.
 * - Undo (`undoUpdate`) pushes the old commit back first, with the same lease, and only then puts
 *   the branch back here, so a failed push changes nothing anywhere.
 */

/** A fetch or push talks to the remote, which can be slow. */
const NETWORK = 120_000
/** A rebase of many commits on a big repo. */
const REBASE = 300_000

/** No hooks: the repo's own code doesn't run because pockagent ran git. */
const NO_HOOKS = ['-c', 'core.hooksPath=/dev/null']
/** No editor (none can open with no terminal), nothing squashed, nothing stashed, only this branch. */
const REBASE_ARGS = [
  ...NO_HOOKS,
  '-c',
  'core.editor=true',
  'rebase',
  '--no-update-refs',
  '--no-autosquash',
  '--no-autostash',
]

const sha = (folder: string, ref: string): Promise<string | null> =>
  runGit(folder, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).then(
    (out) => out || null,
    () => null,
  )

const isAncestor = (folder: string, older: string, newer: string): Promise<boolean> =>
  runGit(folder, ['merge-base', '--is-ancestor', older, newer]).then(
    () => true,
    () => false,
  )

const MARKERS: [string, string][] = [
  ['rebase-merge', 'a rebase'],
  ['rebase-apply', 'a rebase'],
  ['MERGE_HEAD', 'a merge'],
  ['CHERRY_PICK_HEAD', 'a cherry-pick'],
  ['REVERT_HEAD', 'a revert'],
  ['BISECT_LOG', 'a bisect'],
]

/**
 * A rebase, merge, cherry-pick, revert or bisect stopped half way in this worktree, by its git
 * folder's files (`--git-path`: a worktree's `.git` is a file naming its own).
 */
export async function underWay(folder: string): Promise<string | null> {
  const paths = await runGit(folder, [
    'rev-parse',
    '--path-format=absolute',
    ...MARKERS.flatMap(([name]) => ['--git-path', name]),
  ])
  const found = paths.split('\n').findIndex((path) => existsSync(path))
  return found < 0 ? null : MARKERS[found]![1]
}

/** The branch's remote and its name there, from its upstream; null with none. */
async function upstreamOf(folder: string, branch: string): Promise<{ remote: string; name: string } | null> {
  const remote = await runGit(folder, ['config', '--get', `branch.${branch}.remote`]).catch(() => '')
  const merge = await runGit(folder, ['config', '--get', `branch.${branch}.merge`]).catch(() => '')
  // `.` is a branch tracking another local one: not a remote to push to.
  if (remote && remote !== '.' && merge.startsWith('refs/heads/'))
    return { remote, name: merge.slice('refs/heads/'.length) }
  return null
}

/** The remote's default branch, as `git clone` set `refs/remotes/<remote>/HEAD`. */
async function defaultBranch(folder: string, remote: string): Promise<string | null> {
  const ref = await runGit(folder, ['symbolic-ref', '--quiet', `refs/remotes/${remote}/HEAD`]).catch(() => '')
  return ref.startsWith(`refs/remotes/${remote}/`) ? ref.slice(`refs/remotes/${remote}/`.length) : null
}

/**
 * Fetches one branch of the remote into its remote-tracking ref, by an explicit refspec, and
 * resolves to its commit, or null when the remote hasn't that branch (asked first: fetching one
 * that isn't there fails the whole fetch).
 */
async function fetchBranch(folder: string, remote: string, name: string): Promise<string | null> {
  const listed = await runGit(folder, ['ls-remote', '--heads', remote, `refs/heads/${name}`], NETWORK)
  if (!listed) return null
  await runGit(folder, ['fetch', '--no-tags', remote, `+refs/heads/${name}:refs/remotes/${remote}/${name}`], NETWORK)
  return sha(folder, `refs/remotes/${remote}/${name}`)
}

export interface UpdateOptions {
  /**
   * Runs just before the rebase; what it returns runs once the push is done (or it stopped). Main
   * holds every reply in a chat working in this folder from starting meanwhile; it throws when one
   * is running now, and nothing has changed yet.
   */
  hold?: () => () => void
}

/**
 * Updates the folder's checked-out branch onto `base` on its remote (its pull request's base, or
 * null for the remote's default branch), and pushes it if it was pushed before. Rejects, saying
 * why, when it isn't safe (see the top of this file).
 */
export async function updateBranch(
  folder: string,
  base: string | null,
  { hold }: UpdateOptions = {},
): Promise<UpdateResult> {
  const branch = await runGit(folder, ['branch', '--show-current']).catch(() => '')
  if (!branch) throw new Error('The folder isn’t on a branch, so there’s nothing to update.')
  const doing = await underWay(folder)
  if (doing) throw new Error(`There’s ${doing} under way in this folder. Finish it or abort it first.`)
  const changes = await runGit(folder, ['status', '--porcelain', '--untracked-files=no'])
  if (changes) throw new Error(`${branch} has changes not committed. Commit or stash them first.`)

  const up = await upstreamOf(folder, branch)
  const remotes = (await runGit(folder, ['remote'])).split('\n').filter(Boolean)
  const remote = up?.remote ?? (remotes.includes('origin') ? 'origin' : remotes[0])
  if (!remote) throw new Error('The repo has no remote to update from.')
  const main = await defaultBranch(folder, remote)
  const onto = base ?? main
  if (!onto) throw new Error(`Couldn’t tell ${remote}’s default branch. Run git remote set-head ${remote} --auto.`)
  // Never the default branch: everyone's work sits on it.
  if (branch === main || (!up && branch === onto))
    throw new Error(`pockagent doesn’t rewrite ${branch}: it’s the branch everyone builds on.`)
  if (up?.name === main)
    throw new Error(`pockagent doesn’t rewrite ${branch}: it pushes to ${main}, the branch everyone builds on.`)
  if (onto === (up?.name ?? branch)) throw new Error(`${branch} can’t be updated onto itself.`)

  const ontoSha = await fetchBranch(folder, remote, onto)
  if (!ontoSha) throw new Error(`${remote} has no branch ${onto} to update onto.`)
  const remoteBefore = up ? await fetchBranch(folder, remote, up.name) : null
  const before = (await sha(folder, 'HEAD'))!

  // Someone else's commits on the remote: ones whose change this copy hasn't, in any commit.
  if (remoteBefore && remoteBefore !== before) {
    const theirs = await runGit(folder, [
      'rev-list',
      '--count',
      '--cherry-pick',
      '--right-only',
      '--no-merges',
      `${before}...${remoteBefore}`,
    ])
    if (Number(theirs) > 0)
      throw new Error(
        `${remote}/${up!.name} has ${theirs} commit${theirs === '1' ? '' : 's'} this copy hasn’t: someone else pushed to it. Pull them first, so updating doesn’t throw them away.`,
      )
  }

  if (await isAncestor(folder, ontoSha, before)) return { state: 'current', branch, base: onto }

  const merges = await runGit(folder, ['rev-list', '--count', '--merges', `${ontoSha}..${before}`])
  if (Number(merges) > 0)
    throw new Error(`${branch} has merge commits of its own, which a rebase would flatten. Update it in a terminal.`)

  const release = hold?.() ?? (() => {})
  try {
    try {
      await runGit(folder, [...REBASE_ARGS, ontoSha], REBASE)
    } catch (error) {
      if (!(await underWay(folder).catch(() => null))) throw error
      const files = (await runGit(folder, ['diff', '--name-only', '--diff-filter=U']).catch(() => ''))
        .split('\n')
        .filter(Boolean)
      await runGit(folder, ['rebase', '--abort'])
      if (!files.length) throw error
      return { state: 'conflicts', branch, base: onto, files }
    }
    const after = (await sha(folder, 'HEAD'))!
    const replayed = Number(await runGit(folder, ['rev-list', '--count', `${ontoSha}..${after}`]))
    const done: UpdateDone = {
      id: randomUUID(),
      folder,
      branch,
      remote,
      upstream: remoteBefore ? up!.name : null,
      base: onto,
      onto: ontoSha,
      before,
      after,
      remoteBefore,
      replayed,
      pushed: false,
    }
    if (!remoteBefore) return { state: 'updated', done }
    try {
      await push(folder, remote, up!.name, remoteBefore, after)
      done.pushed = true
    } catch (error) {
      done.pushError = (error as Error).message
    }
    return { state: 'updated', done }
  } finally {
    release()
  }
}

/** Moves `ref` on the remote from `from` to `to`, only if it's still at `from`. */
async function push(folder: string, remote: string, ref: string, from: string, to: string): Promise<void> {
  await runGit(
    folder,
    // No `+` on the refspec: it would push over the lease, whatever the remote has now.
    [
      ...NO_HOOKS,
      'push',
      '--porcelain',
      `--force-with-lease=refs/heads/${ref}:${from}`,
      remote,
      `${to}:refs/heads/${ref}`,
    ],
    NETWORK,
  )
}

/**
 * Puts back what `updateBranch` did: on the remote first when it pushed (only if nobody pushed
 * since; a branch deleted after its merge fails here, changing nothing), then the branch here.
 * Refuses once the branch has moved on here, or with changes not committed, rather than lose them.
 * Resolves to whether it pushed.
 */
export async function undoUpdate(done: UpdateDone, { hold }: UpdateOptions = {}): Promise<{ pushed: boolean }> {
  const { folder, branch } = done
  if ((await runGit(folder, ['branch', '--show-current']).catch(() => '')) !== branch)
    throw new Error(`The folder isn’t on ${branch} any more, so it can’t be put back.`)
  if ((await sha(folder, 'HEAD')) !== done.after)
    throw new Error(`${branch} has new commits since it was updated, so it can’t be put back.`)
  if (await underWay(folder)) throw new Error('Something is under way in this folder. Finish it or abort it first.')
  if (await runGit(folder, ['status', '--porcelain', '--untracked-files=no']))
    throw new Error(`${branch} has changes not committed. Commit or stash them first.`)
  const pushes = done.pushed && done.upstream && done.remoteBefore
  const release = hold?.() ?? (() => {})
  try {
    if (pushes) await push(folder, done.remote, done.upstream!, done.after, done.remoteBefore!)
    // `--keep`, not `--hard`: a file not tracked that the old commit has stays as you left it.
    await runGit(folder, [...NO_HOOKS, 'reset', '--keep', done.before])
  } finally {
    release()
  }
  return { pushed: !!pushes }
}
