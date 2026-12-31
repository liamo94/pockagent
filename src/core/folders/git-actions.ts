import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { RepoState } from '@shared/types'
import { hooksIn } from './run-git'
import { defaultRef } from './settled'

const run = promisify(execFile)

/**
 * Committing what a reply changed, pushing it and opening a pull request, from the Changed row: what
 * you'd do in a terminal after the harness finished. Each runs git (or GitHub's `gh`) in the repo,
 * only when you click, and only on the reply's own files.
 */

/**
 * Where the repo at `root` stands, for the Changed row: its branch, base, remote, how far ahead,
 * and which of `files` have changes not committed. With `after` (the reply's snapshot of how it left
 * them), whether HEAD has `files` just so: committed, rather than thrown away or changed since.
 */
export async function repoState(root: string, files: string[] = [], after?: string): Promise<RepoState> {
  const branch = (await git(root, ['branch', '--show-current']).catch(() => '')).trim() || null
  const remotes = (await git(root, ['remote']).catch(() => '')).split('\n').filter(Boolean)
  const remote = remotes.includes('origin') ? 'origin' : (remotes[0] ?? null)
  // The default branch as the rest of pockagent judges it (GitHub's first, review of #629): a repo
  // whose default is `develop` has no `origin/HEAD` to say so, and `main` there isn't the base.
  const ref = await defaultRef(root).catch(() => null)
  const base = ref
    ? ref.startsWith('refs/heads/')
      ? ref.slice('refs/heads/'.length)
      : ref.slice(`refs/remotes/${remote}/`.length)
    : 'main'
  const upstream = await git(root, ['rev-list', '--count', '@{upstream}..HEAD']).catch(() => null)
  // `-z`, so a path with a space or an accent comes as it is, not quoted.
  const status = files.length ? await git(root, ['status', '--porcelain', '-z', '--', ...files]).catch(() => '') : ''
  const uncommitted = uncommittedOf(status)
  const committed =
    !!after && files.length > 0 && uncommitted.length === 0
      ? await git(root, ['diff', '--quiet', after, 'HEAD', '--', ...files]).then(
          () => true,
          () => false,
        )
      : false
  return {
    branch,
    base,
    remote,
    ahead: upstream === null ? null : Number(upstream.trim()),
    uncommitted,
    ...(after && { committed }),
  }
}

/** The paths in `git status --porcelain -z`: a rename's new one, its old one after it skipped. */
function uncommittedOf(status: string): string[] {
  const entries = status.split('\0')
  const paths: string[] = []
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!
    if (!entry) continue
    paths.push(entry.slice(3))
    if (entry[0] === 'R' || entry[0] === 'C') i++
  }
  return paths
}

/**
 * Commits `files` (the reply's) with `message`, leaving anything else you have staged or changed
 * alone. Resolves to the new commit's short hash.
 */
export async function commitFiles(root: string, files: string[], message: string): Promise<string> {
  if (!message.trim()) throw new Error('Write a commit message first.')
  if (files.length === 0) throw new Error('There’s nothing of this reply’s to commit.')
  // `--` before paths; `add -A` so a deleted file's deletion goes in too.
  await git(root, ['add', '-A', '--', ...files])
  await git(root, ['commit', '-m', message.trim(), '--only', '--', ...files])
  return (await git(root, ['rev-parse', '--short', 'HEAD'])).trim()
}

/**
 * Pushes the branch to its remote, setting it as upstream the first time. Never the base branch
 * itself (`main`): what's on it goes through a pull request (`openPullRequest`).
 */
export async function pushBranch(root: string): Promise<{ remote: string; branch: string }> {
  const state = await repoState(root)
  if (!state.branch) throw new Error('The repo isn’t on a branch, so there’s nothing to push.')
  if (!state.remote) throw new Error('The repo has no remote to push to.')
  if (state.branch === state.base)
    throw new Error(`pockagent doesn’t push ${state.base} itself. Open a pull request instead.`)
  await git(root, ['push', '-u', state.remote, state.branch], 120_000)
  return { remote: state.remote, branch: state.branch }
}

/**
 * Opens a pull request for the branch with GitHub's `gh`, pushing it first if it isn't. Resolves to
 * its address. On the base branch itself (`main`), its commits the remote doesn't have move to a new
 * branch, `newBranch`, first (`moveToBranch`), so the base branch is never pushed.
 */
export async function openPullRequest(
  root: string,
  title: string,
  body: string,
  gh: string,
  newBranch: string,
): Promise<string> {
  let state = await repoState(root)
  if (!state.branch) throw new Error('The repo isn’t on a branch.')
  if (state.branch === state.base) {
    await moveToBranch(root, state, newBranch)
    state = await repoState(root)
  }
  if (state.ahead === null || state.ahead > 0) await pushBranch(root)
  // No message given: the branch's latest commit's.
  if (!title.trim()) ({ title, body } = splitMessage(await git(root, ['log', '-1', '--format=%B'])))
  const out = await command(gh, root, ['pr', 'create', '--base', state.base, '--title', title, '--body', body], 60_000)
  const url = /https:\/\/\S+/.exec(out)?.[0]
  if (!url) throw new Error('GitHub didn’t say where the pull request is.')
  return url
}

/**
 * Moves the base branch's commits that its remote doesn't have onto a new branch, for a pull
 * request: the folder switches to the new branch (your uncommitted changes come along, as
 * `git switch -c` carries them), and the base branch goes back to where its remote has it. Nothing
 * is lost: the commits are on the new branch. A name taken gets `-2`, `-3`…
 */
export async function moveToBranch(root: string, state: RepoState, name: string): Promise<string> {
  if (!state.remote) throw new Error('The repo has no remote to open a pull request on.')
  const upstream = (await git(root, ['rev-parse', '--abbrev-ref', '@{upstream}']).catch(() => '')).trim()
  if (!upstream) throw new Error(`${state.base} has no branch on ${state.remote} to open a pull request into.`)
  if (state.ahead === 0) throw new Error(`There’s nothing on ${state.base} that ${state.remote} doesn’t have.`)
  const taken = async (branch: string): Promise<boolean> =>
    git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]).then(
      () => true,
      () => false,
    )
  let branch = name
  for (let n = 2; await taken(branch); n++) branch = `${name}-${n}`
  await git(root, ['switch', '-c', branch])
  await git(root, ['branch', '-f', state.base, upstream])
  return branch
}

/** A commit message's first line and the rest, as a pull request's title and body. */
export function splitMessage(message: string): { title: string; body: string } {
  const [title = '', ...rest] = message.trim().split('\n')
  return { title: title.trim(), body: rest.join('\n').trim() }
}

const git = (cwd: string, args: string[], timeout = 30_000): Promise<string> => command('git', cwd, args, timeout)

async function command(program: string, cwd: string, args: string[], timeout: number): Promise<string> {
  try {
    // A fork's code runs none of the repo's hooks (Commit, Push: end-of-phase review of Phase 15).
    return (await run(program, [...(program === 'git' ? hooksIn(cwd) : []), ...args], { cwd, timeout })).stdout
  } catch (error) {
    const said = ((error as { stderr?: string }).stderr ?? '').trim()
    const name = program.split('/').at(-1)
    throw new Error(said ? `${name} ${args[0]}: ${said.split('\n').at(-1)}` : `${name} ${args[0]} failed.`, {
      cause: error,
    })
  }
}
