import { randomUUID } from 'node:crypto'
import type { CommitLine, PullOffer, PullResult, UpdateDone, UpdateResult } from '@shared/git'
import { needsGit, runGit } from './run-git'
import { NO_HOOKS, replay, underWay, UpdateLater, type UpdateOptions } from './update-branch'

/**
 * Pull (Liam; 15.10c): the branch's upstream, fetched and fast-forwarded into it. When both have
 * moved on, it changes nothing and offers a rebase instead, saying what it would replay; Rebase
 * replays the branch's commits on the upstream's, as `git pull --rebase` does, and pushes nothing.
 *
 * What a critic broke first, in scratch repos (each point is something it did):
 * - Commits the upstream has already, by their change, aren't replayed, nor listed: the rebase is
 *   given the upstream itself (`rebase <onto>`), not the commit the branch left it at, which
 *   replays every one and conflicts where `git pull --rebase` doesn't.
 * - An upstream force-pushed to drop commits the branch had pulled: those aren't the branch's own,
 *   so they're left out (`--fork-point`, as `git pull --rebase` does), and the offer names them,
 *   as one of them could be yours, pushed, then dropped by someone's force push.
 * - A file the upstream started tracking that's ignored here (a `.env`) is never written over: the
 *   fast-forward has `--no-overwrite-ignore`, and the rebase refuses (update-branch.ts `replay`).
 * - The fast-forward ignores `merge.autoStash`, which put an entry on the stash every worktree
 *   shares and left conflict markers in your files.
 * - The offer stays in main (`id`): Rebase replays exactly what it listed, onto exactly the commit
 *   it fetched, or refuses (a fetch since moved it, an agent committed, a switch to another branch).
 * - No hooks, and while it runs no reply starts in a chat working in the folder (`hold`).
 */

/** A fetch talks to the remote, which can be slow. */
const NETWORK = 120_000
/** How many commits the offer lists by subject. */
const LISTED = 20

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

const count = async (folder: string, args: string[]): Promise<number> =>
  Number(await runGit(folder, ['rev-list', '--count', ...args]))

/** The commits `args` names, oldest first: the first `LISTED`, and how many in all. */
async function commits(folder: string, args: string[]): Promise<{ list: CommitLine[]; total: number }> {
  const out = await runGit(folder, ['log', '--reverse', '--format=%H%x00%s', ...args])
  const lines = out.split('\n').filter(Boolean)
  const list = lines.slice(0, LISTED).map((line) => {
    const [sha, subject] = line.split('\0')
    return { sha: sha!, subject: subject ?? '' }
  })
  return { list, total: lines.length }
}

/** Where the branch pulls from: its remote-tracking ref (a local branch's own), and in words. */
interface Upstream {
  remote: string
  name: string
  ref: string
  words: string
}

/** The pull kept in main till Rebase (`id`): what was offered, from where, onto which commit. */
export interface OfferKept {
  offer: PullOffer
  folder: string
  ref: string
  remote: string
  head: string
  onto: string
  /** The fork point, when the upstream dropped commits the branch has: replayed from there. */
  from: string | null
}

/**
 * Pulls the folder's branch. Fast-forwards when it can; when both moved on, changes nothing and
 * resolves to what a rebase would do (`diverged`, with what to keep for Rebase).
 */
export async function pull(
  folder: string,
  { hold }: Pick<UpdateOptions, 'hold'> = {},
): Promise<{ result: PullResult; kept?: OfferKept }> {
  const branch = await runGit(folder, ['branch', '--show-current']).catch(() => '')
  if (!branch) throw new Error('The repo isn’t on a branch, so there’s nothing to pull into.')
  const doing = await underWay(folder)
  if (doing) throw new Error(`There’s ${doing} under way in this folder. Finish it or abort it first.`)
  const up = await upstreamOf(folder, branch)
  const onto = await fetchUpstream(folder, up)
  const head = (await sha(folder, 'HEAD'))!
  const pulled = (n: number): { result: PullResult } => ({
    result: { state: 'pulled', branch, upstream: up.words, commits: n },
  })
  if (await isAncestor(folder, onto, head)) return pulled(0)
  if (await isAncestor(folder, head, onto)) {
    const release = (await hold?.()) ?? (() => {})
    try {
      if ((await sha(folder, 'HEAD')) !== head) throw new UpdateLater(`${branch} moved meanwhile. Pull again.`)
      await fastForward(folder, onto, up.words)
    } finally {
      release()
    }
    return pulled(await count(folder, [`${head}..${onto}`]))
  }

  // Both moved on: what a rebase would replay, as `git pull --rebase` works it out.
  const base = await runGit(folder, ['merge-base', head, onto]).catch(() => '')
  if (!base)
    throw new Error(`${branch} and ${up.words} have no history in common, so one can’t be rebased onto the other.`)
  const fork = await runGit(folder, ['merge-base', '--fork-point', up.ref, head]).catch(() => '')
  const from = fork && fork !== base ? fork : null
  const replaying = await commits(folder, [
    '--no-merges',
    '--cherry-pick',
    '--right-only',
    `${onto}...${head}`,
    ...(from ? [`^${from}`] : []),
  ])
  const leftOut = from
    ? await commits(folder, ['--no-merges', '--cherry-pick', '--right-only', `${onto}...${from}`])
    : { list: [], total: 0 }
  const merges = (await count(folder, ['--merges', `${from ?? base}..${head}`])) > 0
  const oldest = replaying.list[0]?.sha
  const alsoOn = oldest ? await holding(folder, oldest, branch, up.ref) : []
  // Rebase would refuse these (Review 3), so the offer names them rather than offering it.
  const uncommitted = (await runGit(folder, ['diff', '--name-only', 'HEAD']).catch(() => ''))
    .split('\n')
    .filter(Boolean)
  const offer: PullOffer = {
    id: randomUUID(),
    branch,
    upstream: up.words,
    incoming: await count(folder, [`${head}..${onto}`]),
    replay: replaying.list,
    replaying: replaying.total,
    leftOut: leftOut.list,
    leavingOut: leftOut.total,
    merges,
    alsoOn,
    uncommitted,
  }
  return {
    result: { state: 'diverged', offer },
    kept: { offer, folder, ref: up.ref, remote: up.remote, head, onto, from },
  }
}

/**
 * Rebase, from Pull's offer (`kept`): the branch's commits replayed onto the upstream commit the
 * offer fetched. Refuses when anything it listed has changed since; a conflict goes to `fix` (the
 * chat whose worktree this is) or puts everything back. Nothing is pushed.
 */
export async function rebaseOnUpstream(
  kept: OfferKept,
  { hold, fix }: Pick<UpdateOptions, 'hold' | 'fix'> = {},
): Promise<UpdateResult> {
  const { folder, offer, head, onto, from, ref } = kept
  const { branch, upstream } = offer
  await needsGit(2, 38, 'Rebase')
  if ((await runGit(folder, ['branch', '--show-current']).catch(() => '')) !== branch)
    throw new Error(`The folder isn’t on ${branch} any more. Pull again.`)
  const doing = await underWay(folder)
  if (doing) throw new Error(`There’s ${doing} under way in this folder. Finish it or abort it first.`)
  if (await runGit(folder, ['status', '--porcelain', '--untracked-files=no']))
    throw new Error(`${branch} has changes not committed. Commit or stash them first.`)
  if ((await sha(folder, 'HEAD')) !== head) throw new Error(`${branch} has moved since. Pull again.`)
  if (offer.merges)
    throw new Error(`${branch} has merge commits of its own, which a rebase would flatten. Merge it in a terminal.`)

  const release = (await hold?.()) ?? (() => {})
  try {
    // The commit the offer fetched: a fetch since (⌘K's branch page fetches) moved or pruned it.
    const now = await sha(folder, ref)
    if (now !== onto) throw new Error(`${upstream} ${now ? 'has moved' : 'has gone'} since it was fetched. Pull again.`)
    // From the fork point only when the upstream dropped commits: there the ref, as it's still at
    // `onto`, tells git which of the branch's commits the upstream has by their change.
    const target = from ? ['--fork-point', '--onto', onto, ref] : [onto]
    const replayed = await replay(folder, { branch, before: head, ontoSha: onto, base: upstream, target, fix })
    if (replayed.state === 'conflicts') return { ...replayed, branch, base: upstream }
    const { after, fixed } = replayed
    const done: UpdateDone = {
      id: randomUUID(),
      folder,
      branch,
      remote: kept.remote,
      upstream: null,
      base: upstream,
      onto,
      before: head,
      after,
      remoteBefore: null,
      replayed: await count(folder, [`${onto}..${after}`]),
      unpushed: 0,
      pushed: false,
      ...(fixed && { fixed }),
      pulled: { incoming: offer.incoming },
    }
    return { state: 'updated', done }
  } finally {
    release()
  }
}

/** The branch's upstream, or why it has none to pull from. */
async function upstreamOf(folder: string, branch: string): Promise<Upstream> {
  const remote = await runGit(folder, ['config', '--get', `branch.${branch}.remote`]).catch(() => '')
  const merge = await runGit(folder, ['config', '--get', `branch.${branch}.merge`]).catch(() => '')
  if (!remote || !merge.startsWith('refs/heads/'))
    throw new Error(`${branch} has no upstream to pull from. Push it first.`)
  const name = merge.slice('refs/heads/'.length)
  // `.`: a branch tracking another one here, with nothing to fetch (15.10c critic).
  if (remote === '.') return { remote, name, ref: merge, words: name }
  return { remote, name, ref: `refs/remotes/${remote}/${name}`, words: `${remote}/${name}` }
}

/**
 * Fetches the upstream into its remote-tracking ref by an explicit refspec, asking first (a branch
 * deleted after its merge fails the whole fetch), and resolves to its commit.
 */
async function fetchUpstream(folder: string, up: Upstream): Promise<string> {
  if (up.remote !== '.') {
    const listed = await runGit(folder, ['ls-remote', '--heads', up.remote, `refs/heads/${up.name}`], NETWORK).catch(
      (error: Error) => {
        throw new Error(`Couldn’t reach ${up.remote}: ${error.message}`)
      },
    )
    if (!listed)
      throw new Error(`${up.words} is gone from ${up.remote} (deleted after its merge?), so there’s nothing to pull.`)
    await runGit(folder, ['fetch', '--no-tags', up.remote, `+refs/heads/${up.name}:${up.ref}`], NETWORK)
  }
  const onto = await sha(folder, up.ref)
  if (!onto) throw new Error(`${up.words} isn’t there to pull from.`)
  return onto
}

/**
 * `git merge --ff-only`, never writing over an ignored file, never stashing (`merge.autoStash`),
 * with no hooks. Changes in the way are named, as git lists them on the lines after its error.
 */
async function fastForward(folder: string, onto: string, upstream: string): Promise<void> {
  try {
    await runGit(folder, [
      ...NO_HOOKS,
      'merge',
      '--ff-only',
      '--no-autostash',
      '--no-overwrite-ignore',
      '--quiet',
      onto,
    ])
  } catch (error) {
    const said = (error as { cause?: { stderr?: string } }).cause?.stderr ?? ''
    const listed = (heading: RegExp): string[] => {
      const lines = said.split('\n')
      const at = lines.findIndex((l) => heading.test(l))
      if (at < 0) return []
      const files: string[] = []
      for (const line of lines.slice(at + 1)) {
        if (!/^\s/.test(line) || !line.trim()) break
        files.push(line.trim())
      }
      return files
    }
    const names = (files: string[]): string =>
      files.length > 3 ? `${files.slice(0, 3).join(', ')} and ${files.length - 3} more` : files.join(', ')
    const changed = listed(/local changes to the following files would be overwritten/)
    if (changed.length)
      throw new Error(`Your changes to ${names(changed)} would be lost pulling. Commit or stash them first.`, {
        cause: error,
      })
    const untracked = listed(/untracked working tree files would be (overwritten|removed)/)
    if (untracked.length)
      throw new Error(
        `${names(untracked)} here would be written over by ${upstream}’s ${untracked.length === 1 ? 'copy' : 'copies'}. Move ${untracked.length === 1 ? 'it' : 'them'} away first.`,
        { cause: error },
      )
    throw error
  }
}

/** Branches and remote-tracking branches other than this and its upstream with `commit` in them. */
async function holding(folder: string, commit: string, branch: string, upstreamRef: string): Promise<string[]> {
  const refs = await runGit(folder, [
    'for-each-ref',
    '--contains',
    commit,
    '--format=%(refname)',
    'refs/heads',
    'refs/remotes',
  ]).catch(() => '')
  return refs
    .split('\n')
    .filter((ref) => ref && ref !== `refs/heads/${branch}` && ref !== upstreamRef && !ref.endsWith('/HEAD'))
    .map((ref) => ref.replace(/^refs\/(heads|remotes)\//, ''))
}
