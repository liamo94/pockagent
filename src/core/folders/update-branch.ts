import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import type { UpdateDone, UpdateResult } from '@shared/git'
import type { FixOutcome } from './fix-conflicts'
import { needsGit, NO_HOOKS, runGit } from './run-git'

/**
 * Update branch (15.8): the branch's commits replayed on its base's latest (`git rebase`), then
 * pushed over the old ones. pockagent runs git, not the chat's agent: Codex in its default sandbox
 * can't write to a worktree's git folder, and Plan can't write at all.
 *
 * What makes it safe to do without asking each time (a separate agent tried it in scratch repos
 * first; each point is something it broke):
 * - Never the repo's default branch (as the remote names it now), nor a branch that pushes to
 *   it; never with changes not committed, or with a rebase, merge, cherry-pick, revert or bisect
 *   already under way; never a branch with merge commits of its own, which a rebase would
 *   flatten, losing how they were fixed.
 * - Never a branch someone else pushed to: when the remote has commits this copy never had,
 *   rebasing would throw them away. An older copy of one of its own commits (rebased here, the
 *   push failed) was this branch once (its reflog), or has the same change (`--cherry-pick`), so
 *   it doesn't count.
 * - Commits here not pushed yet are pushed with it, and the toast says how many; a waiting merge
 *   (15.8b, `expect`) doesn't update until the branch is at the commit it merges.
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
 *   (`rebase --abort`); a conflict says which files, or with `fix` the chat's agent fixes them
 *   (15.9, fix-conflicts.ts), and it's put back only if that stops. No remembered resolutions
 *   (`rerere`), which turned a conflict into a stop with no files named.
 * - `hold` runs from just before the rebase until the push is done: main stops any reply in a chat
 *   working in this folder from starting meanwhile, so an agent never sees a rebase half done.
 *   Passing refusals (a reply running, the remote out of reach) are `UpdateLater`: try again soon.
 * - Undo (`undoUpdate`) pushes the old commit back first, with the same lease, and only then puts
 *   the branch back here, so a failed push changes nothing anywhere.
 */

/** A fetch or push talks to the remote, which can be slow. */
const NETWORK = 120_000
/** A rebase of many commits on a big repo. */
const REBASE = 300_000

/** No hooks: the repo's own code doesn't run because pockagent ran git. */
export { NO_HOOKS }
/**
 * No remembered resolutions (`rerere`, 15.8 review): with `rerere.autoUpdate` a conflict git
 * resolved the way it was once resolved stops with no file left in conflict, which read as some
 * other failure; 15.9's agent mustn't be handed an old resolution as if it were nobody's.
 */
const NO_RERERE = ['-c', 'rerere.enabled=false']
/** No editor (none can open with no terminal), nothing squashed, nothing stashed, only this branch. */
const REBASE_ARGS = [
  ...NO_HOOKS,
  ...NO_RERERE,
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

/**
 * The remote's default branch, as the remote says it now (15.8 review):
 * `refs/remotes/<remote>/HEAD` is missing in a repo that began with `git init` and `git remote
 * add`, and stale once the default branch is renamed, and either let a branch called main be
 * rewritten. That ref only when the remote won't say (a server too old to name its HEAD).
 */
async function defaultBranch(folder: string, remote: string): Promise<string | null> {
  const said = await runGit(folder, ['ls-remote', '--symref', remote, 'HEAD'], NETWORK).catch((error: Error) => {
    throw new UpdateLater(`Couldn’t reach ${remote}: ${error.message}`, true)
  })
  const named = /^ref: refs\/heads\/(\S+)\tHEAD$/m.exec(said)?.[1]
  if (named) return named
  const ref = await runGit(folder, ['symbolic-ref', '--quiet', `refs/remotes/${remote}/HEAD`]).catch(() => '')
  return ref.startsWith(`refs/remotes/${remote}/`) ? ref.slice(`refs/remotes/${remote}/`.length) : null
}

/**
 * Fetches one branch of the remote into its remote-tracking ref, by an explicit refspec, and
 * resolves to its commit, or null when the remote hasn't that branch (asked first: fetching one
 * that isn't there fails the whole fetch).
 */
async function fetchBranch(folder: string, remote: string, name: string): Promise<string | null> {
  try {
    const listed = await runGit(folder, ['ls-remote', '--heads', remote, `refs/heads/${name}`], NETWORK)
    if (!listed) return null
    await runGit(folder, ['fetch', '--no-tags', remote, `+refs/heads/${name}:refs/remotes/${remote}/${name}`], NETWORK)
  } catch (error) {
    throw new UpdateLater(`Couldn’t reach ${remote}: ${(error as Error).message}`, true)
  }
  return sha(folder, `refs/remotes/${remote}/${name}`)
}

/**
 * Not now, but maybe in a minute (15.8 review): a chat replying in the folder, the folder held by
 * another update, the remote out of reach, commits not pushed yet. A waiting merge (15.8b) tries
 * again on its next pass rather than give up; `counts` says whether that try counts towards its
 * few (a remote that stays out of reach shouldn't be asked for ever).
 */
export class UpdateLater extends Error {
  readonly later = true
  constructor(
    message: string,
    readonly counts = false,
  ) {
    super(message)
  }
}

export interface UpdateOptions {
  /**
   * Runs just before the rebase; what it resolves to runs once the push is done (or it stopped).
   * Main holds every reply in a chat working in this folder from starting meanwhile; it rejects
   * (`UpdateLater`) when one is replying or starting now, and nothing has changed yet.
   */
  hold?: () => Promise<() => void>
  /**
   * The commit the branch has to be at (15.8b: the one the merge was asked for). Anything else,
   * commits not pushed above it most often, isn't updated: they'd be pushed, then merged, unseen.
   */
  expect?: string
  /** The branch on the remote it has to push to (15.8b: the pull request's), not another. */
  upstream?: string
  /**
   * Asked once the rebase is done, just before the push (15.8b: the merge wasn't cancelled meanwhile).
   * False puts the branch back as it was, here, pushes nothing, and rejects with `UpdateLater`.
   */
  stillWanted?: () => boolean
  /**
   * When the push fails, put the branch back as it was rather than leave it rebased here and not on
   * the remote (15.8b, where nobody has an Undo: an agent finding its branch diverged pulls the old
   * commits back in or force-pushes over whoever made the push fail). `done.putBack` says it did.
   */
  putBackIfPushFails?: boolean
  /**
   * Fixes the conflicts a rebase stopped on (15.9: the chat's agent, fix-conflicts.ts), in the
   * worktree's top folder, while the hold is on. Left out, a conflict puts everything back.
   */
  fix?: (top: string, base: string) => Promise<FixOutcome>
  /**
   * A restack (15.10a, restack.ts): the old head of pull request `pr`, which the branch was built
   * on and which has merged by squash or rebase. Only the commits after it are replayed
   * (`rebase --onto`), as the base has the ones up to it already, as new commits.
   */
  past?: { sha: string; pr: number }
}

/**
 * Updates the folder's checked-out branch onto `base` on its remote (its pull request's base, or
 * null for the remote's default branch), and pushes it if it was pushed before. Rejects, saying
 * why, when it isn't safe (see the top of this file).
 */
export async function updateBranch(
  folder: string,
  base: string | null,
  { hold, expect, upstream, stillWanted, putBackIfPushFails, fix, past }: UpdateOptions = {},
): Promise<UpdateResult> {
  await needsGit(2, 38, 'Update branch')
  const branch = await runGit(folder, ['branch', '--show-current']).catch(() => '')
  if (!branch) throw new Error('The folder isn’t on a branch, so there’s nothing to update.')
  const doing = await underWay(folder)
  if (doing) throw new UpdateLater(`There’s ${doing} under way in this folder. Finish it or abort it first.`)
  const changes = await runGit(folder, ['status', '--porcelain', '--untracked-files=no'])
  if (changes) throw new UpdateLater(`${branch} has changes not committed. Commit or stash them first.`)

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
  if (upstream !== undefined && up?.name !== upstream)
    throw new Error(
      `${branch} pushes to ${up ? `${up.remote}/${up.name}` : 'nowhere'}, not to ${upstream}, the pull request’s branch.`,
    )

  const ontoSha = await fetchBranch(folder, remote, onto)
  if (!ontoSha) throw new Error(`${remote} has no branch ${onto} to update onto.`)
  const remoteBefore = up ? await fetchBranch(folder, remote, up.name) : null
  const before = (await sha(folder, 'HEAD'))!
  if (expect && before !== expect) {
    const ahead = Number(await runGit(folder, ['rev-list', '--count', `${expect}..${before}`]).catch(() => '0'))
    throw new UpdateLater(
      ahead > 0 && (await isAncestor(folder, expect, before))
        ? `${branch} has ${ahead} commit${ahead === 1 ? '' : 's'} here not pushed yet, which updating would push and merge.`
        : `${branch} here isn’t at the commit it merges.`,
    )
  }

  // Someone else's commits on the remote: ones this copy never had, nor one with the same change.
  if (remoteBefore && remoteBefore !== before) {
    const theirs = await othersCommits(folder, branch, before, remoteBefore)
    if (theirs > 0)
      throw new Error(
        `${remote}/${up!.name} has ${theirs} commit${theirs === 1 ? '' : 's'} this copy never had: pushed from somewhere else. Pull ${theirs === 1 ? 'it' : 'them'} first, so updating doesn’t throw ${theirs === 1 ? 'it' : 'them'} away.`,
      )
  }
  // Commits pushed for the first time, said in the toast (15.8 review).
  const unpushed = remoteBefore ? await notPushed(folder, before, remoteBefore) : 0

  // A restack's old head below has to be in the branch, else there's nothing to leave out of it.
  if (past && !(await isAncestor(folder, past.sha, before)))
    throw new Error(`${branch} here doesn’t have #${past.pr}’s old commits, so it can’t be restacked past them.`)
  if (!past && (await isAncestor(folder, ontoSha, before))) return { state: 'current', branch, base: onto }

  // From the commit it's replayed from: a restack's merge commits below it go with the one below.
  const from = past?.sha ?? ontoSha
  const merges = await runGit(folder, ['rev-list', '--count', '--merges', `${from}..${before}`])
  if (Number(merges) > 0)
    throw new Error(`${branch} has merge commits of its own, which a rebase would flatten. Update it in a terminal.`)

  const release = (await hold?.()) ?? (() => {})
  try {
    const target = past ? ['--onto', ontoSha, past.sha] : [ontoSha]
    const replayedTo = await replay(folder, { branch, before, ontoSha, base: onto, target, fix })
    if (replayedTo.state === 'conflicts') return { ...replayedTo, branch, base: onto }
    const { after, fixed } = replayedTo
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
      unpushed,
      pushed: false,
      ...(fixed && { fixed }),
      ...(past && { past: { pr: past.pr } }),
    }
    if (!remoteBefore) return { state: 'updated', done }
    if (stillWanted && !stillWanted()) {
      await putBack(folder, before)
      throw new UpdateLater('It was cancelled before the push, so the branch is back as it was.')
    }
    try {
      await push(folder, remote, up!.name, remoteBefore, after)
      done.pushed = true
    } catch (error) {
      done.pushError = (error as Error).message
      if (putBackIfPushFails) {
        await putBack(folder, before)
        done.putBack = true
      }
    }
    return { state: 'updated', done }
  } finally {
    release()
  }
}

/** How `replay` ended: rebased (`after`), the agent fixing conflicts on the way, or in conflict. */
export type Replayed =
  | { state: 'done'; after: string; fixed?: UpdateDone['fixed'] }
  | { state: 'conflicts'; files: string[]; stopped?: string; rounds?: number }

/**
 * The rebase itself, for Update branch and Pull's rebase (15.10c), run while the hold is on:
 * `target` is the rebase's own arguments (`[onto]`, `['--onto', onto, from]`), `ontoSha` where the
 * branch has to end up on, `base` its name in words for the agent. A conflict goes to `fix`, or
 * puts everything back.
 */
export async function replay(
  folder: string,
  {
    branch,
    before,
    ontoSha,
    base,
    target,
    fix,
  }: {
    branch: string
    before: string
    ontoSha: string
    base: string
    target: string[]
    fix?: UpdateOptions['fix']
  },
): Promise<Replayed> {
  // A commit made while it fetched (a reply that ended just then) isn't in what was checked.
  if ((await sha(folder, 'HEAD')) !== before) throw new UpdateLater(`${branch} moved meanwhile, so nothing changed.`)
  await writtenOver(folder, before, ontoSha, base)
  let fixed: UpdateDone['fixed']
  try {
    await runGit(folder, [...REBASE_ARGS, ...target], REBASE)
  } catch (error) {
    if (!(await underWay(folder).catch(() => null))) throw error
    const files = (await runGit(folder, ['diff', '--name-only', '--diff-filter=U']).catch(() => ''))
      .split('\n')
      .filter(Boolean)
    const outcome = files.length && fix ? await tryFix(folder, (top) => fix(top, base)) : null
    if (!outcome?.ok) {
      if (await underWay(folder).catch(() => 'yes')) await abort(folder)
      if (!files.length) throw error
      return { state: 'conflicts', files, ...(outcome && { stopped: outcome.reason, rounds: outcome.rounds }) }
    }
    fixed = { rounds: outcome.rounds, files: outcome.files }
  }
  const after = (await sha(folder, 'HEAD'))!
  if (fixed) {
    // Whatever the fix did, the branch must now sit on the base and be the one checked out.
    const here = await runGit(folder, ['branch', '--show-current']).catch(() => '')
    if (here !== branch)
      throw stopped(
        `${branch} isn’t checked out after the fix, so pockagent stopped. Switch back to it and run git reset --keep ${before} to put it back.`,
        false,
      )
    if (!(await isAncestor(folder, ontoSha, after)))
      await stopAndPutBack(folder, before, `${branch} isn’t on ${base} after the fix, so pockagent stopped.`)
    // A commit the fix left with nothing of its own is stopped in fix-conflicts.ts, before git drops it.
  }
  return { state: 'done', after, ...(fixed && { fixed }) }
}

/**
 * Refuses when the base has a file the branch hasn't and one is on disk there (15.10c critic): a
 * rebase checks the base out first, writing over an ignored file (a `.env` the base started
 * tracking) without a word, as a switch does without `--no-overwrite-ignore`.
 */
async function writtenOver(folder: string, before: string, ontoSha: string, base: string): Promise<void> {
  const top = await runGit(folder, ['rev-parse', '--show-toplevel'])
  const added = (
    await runGit(folder, ['diff', '--name-only', '-z', '--no-renames', '--diff-filter=A', before, ontoSha])
  )
    .split('\0')
    .filter(Boolean)
  const there = added.filter((path) => lstatSync(join(top, path), { throwIfNoEntry: false }))
  if (!there.length) return
  const named = there.length > 3 ? `${there.slice(0, 3).join(', ')} and ${there.length - 3} more` : there.join(', ')
  throw new Error(
    `${named} here would be written over by ${base}’s ${there.length === 1 ? 'copy' : 'copies'}, which git doesn’t track on this branch. Move ${there.length === 1 ? 'it' : 'them'} away first.`,
  )
}

/**
 * How many of the remote's commits (`remoteBefore`, not in `before`) this copy never had (15.8
 * review).
 * Ones the branch here was ever at (its reflog) are its own: an update whose push failed, rebased
 * across lines main changed nearby, has commits with new patch-ids, and `--cherry-pick` alone took
 * the remote's old copies for someone else's, refusing every update after. `--cherry-pick` still
 * counts the same change made here another way (rebased in a terminal) as its own.
 */
async function othersCommits(folder: string, branch: string, before: string, remoteBefore: string): Promise<number> {
  const own = (await runGit(folder, ['reflog', 'show', '--format=%H', `refs/heads/${branch}`, '--']).catch(() => ''))
    .split('\n')
    .filter(Boolean)
  const list = async (args: string[]): Promise<Set<string>> =>
    new Set((await runGit(folder, ['rev-list', '--no-merges', ...args])).split('\n').filter(Boolean))
  const never = await list([remoteBefore, '--not', before, ...new Set(own)])
  if (!never.size) return 0
  const changes = await list(['--cherry-pick', '--right-only', `${before}...${remoteBefore}`])
  return [...never].filter((commit) => changes.has(commit)).length
}

/** The branch's commits the remote hasn't, nor one with the same change (rebased copies of its own). */
async function notPushed(folder: string, before: string, remoteBefore: string): Promise<number> {
  return Number(
    await runGit(folder, [
      'rev-list',
      '--count',
      '--cherry-pick',
      '--left-only',
      '--no-merges',
      `${before}...${remoteBefore}`,
    ]),
  )
}

/**
 * Stops a rebase, putting everything back. When git can't (a lock file left by a git that was
 * stopped), says how to, rather than leave a rebase half done with nobody told.
 */
async function abort(folder: string): Promise<void> {
  await runGit(folder, [...NO_HOOKS, ...NO_RERERE, 'rebase', '--abort']).catch((error: Error) => {
    throw stopped(
      `The rebase stopped half done and pockagent couldn’t put it back (${error.message}). Run git rebase --abort in ${folder}.`,
      false,
    )
  })
}

/**
 * An update that stopped after the fix, saying whether the branch is back as it was (`putBack`), so
 * the chat's report doesn't say it is when it isn't (15.9 review).
 */
function stopped(message: string, putBack: boolean): Error & { putBack: boolean } {
  return Object.assign(new Error(message), { putBack })
}

/** Puts the branch back at `before` and stops, saying `why`; or says how to, if it can't. */
async function stopAndPutBack(folder: string, before: string, why: string): Promise<never> {
  try {
    await putBack(folder, before)
  } catch (error) {
    throw stopped(
      `${why} It couldn’t put the branch back (${(error as Error).message}): run git reset --keep ${before}.`,
      false,
    )
  }
  throw stopped(why, true)
}

/** The branch back at `before`, here. `--keep`, not `--hard`: a file not tracked stays as you left it. */
async function putBack(folder: string, before: string): Promise<void> {
  await runGit(folder, [...NO_HOOKS, 'reset', '--keep', before])
}

/** Runs `fix` in the worktree's top folder; one that throws is a fix that stopped, saying why. */
async function tryFix(folder: string, fix: (top: string) => Promise<FixOutcome>): Promise<FixOutcome> {
  try {
    return await fix(await runGit(folder, ['rev-parse', '--show-toplevel']))
  } catch (error) {
    return { ok: false, reason: (error as Error).message, rounds: 0, files: [] }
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
  const release = (await hold?.()) ?? (() => {})
  try {
    if (pushes) await push(folder, done.remote, done.upstream!, done.after, done.remoteBefore!)
    await putBack(folder, done.before)
  } finally {
    release()
  }
  return { pushed: !!pushes }
}
