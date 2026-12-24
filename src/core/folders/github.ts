import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { checksOf, pullRequestStack, type BranchPullRequests, type RollupEntry } from '@shared/git'
import { githubRepo, type GitHubPlace, type PullRequestInfo } from '@shared/github'

const run = promisify(execFile)

const git = async (cwd: string, args: string[]): Promise<string> =>
  (await run('git', args, { cwd, timeout: 10_000 })).stdout.trim()

/** Whether `ref` names something in the repo, without saying anything when it doesn't. */
const has = (cwd: string, ref: string): Promise<boolean> =>
  git(cwd, ['rev-parse', '--verify', '--quiet', ref]).then(
    () => true,
    () => false,
  )

/**
 * The branch work merges into on `remote`: its default (`remote/HEAD`), else whichever of `main`
 * and `master` it has. A remote added by hand, with no fetch since, has no HEAD. Null when neither.
 */
async function baseBranch(root: string, remote: string): Promise<string | null> {
  const head = await git(root, ['symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`]).catch(() => '')
  if (head) return head.slice(remote.length + 1)
  for (const name of ['main', 'master']) if (await has(root, `refs/remotes/${remote}/${name}`)) return name
  return null
}

/**
 * Where `folder` sits in a repo on GitHub (shared/github.ts), from git alone, so it's quick. Null
 * outside git, or when no remote is on GitHub.
 */
export async function githubPlace(folder: string): Promise<GitHubPlace | null> {
  const root = await git(folder, ['rev-parse', '--show-toplevel']).catch(() => null)
  if (!root) return null
  const remotes = (await git(root, ['remote']).catch(() => '')).split('\n').filter(Boolean)
  const remote = remotes.includes('origin') ? 'origin' : remotes[0]
  if (!remote) return null
  const onGitHub = async (name: string) => githubRepo(await git(root, ['remote', 'get-url', name]).catch(() => ''))
  const repo = await onGitHub(remote)
  if (!repo) return null
  const branch = (await git(root, ['branch', '--show-current']).catch(() => '')) || null
  // `--show-prefix` from the folder: where it is inside the repo, with a / after it.
  const path = (await git(folder, ['rev-parse', '--show-prefix']).catch(() => '')).replace(/\/$/, '')
  return {
    ...repo,
    branch,
    base: await baseBranch(root, remote),
    pushed: !!branch && (await has(root, `refs/remotes/${remote}/${branch}`)),
    upstream: remote !== 'upstream' && remotes.includes('upstream') ? await onGitHub('upstream') : null,
    path,
  }
}

/** The fields `gh` is asked for, and turns into a `PullRequestInfo`. */
const FIELDS = 'number,title,url,state,isDraft,baseRefName,headRefName,isCrossRepository'

interface GhPullRequest {
  number: number
  title: string
  url: string
  state: PullRequestInfo['state']
  isDraft: boolean
  baseRefName: string
  headRefName: string
  isCrossRepository: boolean
  statusCheckRollup?: RollupEntry[]
}

const info = (pr: GhPullRequest): PullRequestInfo => ({
  number: pr.number,
  title: pr.title,
  url: pr.url,
  state: pr.state,
  draft: pr.isDraft,
  base: pr.baseRefName,
  head: pr.headRefName,
  fork: pr.isCrossRepository,
  checks: checksOf(pr.statusCheckRollup),
})

const gh = async (path: string, folder: string, args: string[]): Promise<string> =>
  (await run(path, args, { cwd: folder, timeout: 15_000 })).stdout

/**
 * The checked-out branch's latest pull request, from GitHub's `gh` at `ghPath`, with its checks and
 * the stack of open ones it's in (shared/git.ts), or null: none, `gh` signed out, or GitHub slow to
 * answer. With no branch named, `gh` finds it as it does in a terminal: through the branch's
 * upstream, on a fork's parent. Slower than `githubPlace`, so ⌘K lists the rest first.
 */
export async function branchPullRequest(folder: string, ghPath: string): Promise<BranchPullRequests | null> {
  // Both at once: the open ones are only for the stack, and a stack is rare.
  const [view, list] = await Promise.allSettled([
    gh(ghPath, folder, ['pr', 'view', '--json', `${FIELDS},statusCheckRollup`]),
    gh(ghPath, folder, ['pr', 'list', '--state', 'open', '--limit', '200', '--json', FIELDS]),
  ])
  if (view.status === 'rejected') return null
  const parsed = <T>(json: string): T | null => {
    try {
      return JSON.parse(json) as T
    } catch {
      return null
    }
  }
  const pr = parsed<GhPullRequest>(view.value)
  if (!pr) return null
  // A list that didn't come, or came garbled, only loses the stack, not the pull request.
  const open = (list.status === 'fulfilled' && parsed<GhPullRequest[]>(list.value)) || []
  return { pr: info(pr), stack: pullRequestStack(info(pr), open.map(info)) }
}
