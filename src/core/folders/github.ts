import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { githubRepo, type GitHubPlace, type PullRequestInfo } from '@shared/github'
import { repoState } from './git-actions'

const run = promisify(execFile)

const git = async (cwd: string, args: string[]): Promise<string> =>
  (await run('git', args, { cwd, timeout: 10_000 })).stdout.trim()

/**
 * Where `folder` sits in a repo on GitHub (shared/github.ts), from git alone, so it's quick. Null
 * outside git, or when no remote is on GitHub.
 */
export async function githubPlace(folder: string): Promise<GitHubPlace | null> {
  const root = await git(folder, ['rev-parse', '--show-toplevel']).catch(() => null)
  if (!root) return null
  const state = await repoState(root)
  if (!state.remote) return null
  const repo = githubRepo(await git(root, ['remote', 'get-url', state.remote]).catch(() => ''))
  if (!repo) return null
  // `--show-prefix` from the folder: where it is inside the repo, with a / after it.
  const path = (await git(folder, ['rev-parse', '--show-prefix']).catch(() => '')).replace(/\/$/, '')
  return { ...repo, branch: state.branch, base: state.base, path }
}

/**
 * The open pull request for `branch`, from GitHub's `gh` at `gh`, or null: none, `gh` signed out,
 * or GitHub slow to answer. Slower than `githubPlace`, so ⌘K lists the rest first.
 */
export async function branchPullRequest(folder: string, branch: string, gh: string): Promise<PullRequestInfo | null> {
  try {
    const { stdout } = await run(gh, ['pr', 'view', branch, '--json', 'number,title,url,state'], {
      cwd: folder,
      timeout: 10_000,
    })
    const pr = JSON.parse(stdout) as PullRequestInfo & { state: string }
    return pr.state === 'OPEN' ? { number: pr.number, title: pr.title, url: pr.url } : null
  } catch {
    return null
  }
}
