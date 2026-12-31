import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'
import { checksSummary, pullRequestStack, type BranchPullRequests } from '@shared/git'
import {
  githubRepo,
  type CheckBucket,
  type GitHubPlace,
  type PullRequestCheck,
  type PullRequestInfo,
} from '@shared/github'
import type { GhAnswer, GhProblem } from '@shared/settled'
import { knownDefaultBranch } from './default-branch'
import { restackOf } from './restack'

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
    // GitHub's own answer when it has been asked (default-branch.ts), as it's right where git's
    // `origin/HEAD` is missing or stale.
    base: knownDefaultBranch(repo.name) ?? (await baseBranch(root, remote)),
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
  /** Only asked of the branch's own pull request (`pr view`): its commit, for a restack. */
  headRefOid?: string
  /** Only asked of the branch's own pull request: DIRTY when it conflicts with its base. */
  mergeStateStatus?: string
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
  checks: null,
})

const GH_TIMEOUT_MS = 15_000

/** For an answer bigger or slower than most: a CI job's log, say (Fix it, 15.7). */
export interface GhRunOptions {
  maxBuffer?: number
  timeout?: number
}

const gh = async (path: string, folder: string, args: string[], options: GhRunOptions = {}): Promise<string> =>
  (await run(path, args, { cwd: folder, timeout: GH_TIMEOUT_MS, ...options })).stdout

interface RunError {
  code?: number | string
  killed?: boolean
  stderr?: string
  message?: string
}

/**
 * Why `gh` gave no answer, from how it failed: exit 4 is gh's own "sign in first", a kill is the
 * timeout, ENOENT is no gh where it was found. Null for "no pull requests found", which is an
 * answer: there are none.
 */
export function ghProblem(error: RunError): GhProblem | null {
  const said = `${error.stderr ?? ''}\n${error.message ?? ''}`
  // "no checks reported on the 'x' branch": none yet, which is an answer too.
  if (/no pull requests found|no checks reported/i.test(said)) return null
  if (error.code === 'ENOENT') return 'no-gh'
  // A repo whose remotes aren't on GitHub (GitLab, say): gh's message ends "use `gh auth login`",
  // which isn't signing out (end-of-phase review of Phase 15).
  if (/known GitHub host|no git remotes found/i.test(said)) return 'not-github'
  if (error.code === 4 || /gh auth login|authentication required|bad credentials/i.test(said)) return 'signed-out'
  if (error.killed || error.code === 'ETIMEDOUT') return 'slow'
  if (/error connecting|could not resolve|no such host|network is unreachable|timed? ?out/i.test(said)) return 'offline'
  return 'failed'
}

/**
 * `gh args` in `folder`, as an answer: what it printed, '' for "none found", or why it couldn't. A
 * folder that's gone fails with ENOENT too, which isn't "no gh": it's that one folder that failed.
 */
export async function askGh(
  path: string,
  folder: string,
  args: string[],
  options?: GhRunOptions,
): Promise<GhAnswer<string>> {
  try {
    return { ok: true, value: await gh(path, folder, args, options) }
  } catch (error) {
    if (!existsSync(folder)) return { ok: false, problem: 'failed', message: `${folder} isn’t there.` }
    const problem = ghProblem(error as RunError)
    if (!problem) return { ok: true, value: '' }
    const said = (error as RunError).stderr?.trim().split('\n')[0] || (error as RunError).message || problem
    return { ok: false, problem, message: said }
  }
}

export const parsed = <T>(json: string): T | null => {
  try {
    return JSON.parse(json) as T
  } catch {
    return null
  }
}

/**
 * The checked-out branch's latest pull request, from GitHub's `gh` at `ghPath`, with its checks and
 * the stack of open ones it's in (shared/git.ts): null when it has none, and why when `gh` couldn't
 * say (signed out, slow, offline), so a watcher can tell "none" from "couldn't ask". With no branch
 * named, `gh` finds it as it does in a terminal: through the branch's upstream, on a fork's parent.
 * Slower than `githubPlace`, so ⌘K lists the rest first.
 */
export async function branchPullRequestAnswer(
  folder: string,
  ghPath: string,
): Promise<GhAnswer<BranchPullRequests | null>> {
  // All at once: the open ones are only for the stack, and a stack is rare; the checks, like the
  // view, are the branch's pull request's, found the same way.
  const [view, list, checks, place] = await Promise.all([
    askGh(ghPath, folder, ['pr', 'view', '--json', `${FIELDS},headRefOid,mergeStateStatus`]),
    askGh(ghPath, folder, ['pr', 'list', '--state', 'open', '--limit', '200', '--json', FIELDS]),
    pullRequestChecks(folder, ghPath),
    githubPlace(folder).catch(() => null),
  ])
  if (!view.ok) return view
  const pr = view.value ? parsed<GhPullRequest>(view.value) : null
  if (!pr) return { ok: true, value: null }
  // A list that didn't come, or came garbled, only loses the stack, not the pull request; checks
  // that didn't come only lose the dot.
  const open = (list.ok && parsed<GhPullRequest[]>(list.value)) || []
  const checkList = checks.ok ? checks.value : undefined
  const current = {
    ...info(pr),
    checks: checksSummary(checkList),
    ...(checkList && { checkList }),
    // Conflicts with its base (Review 3): green checks don't make it mergeable.
    ...(pr.state === 'OPEN' && pr.mergeStateStatus === 'DIRTY' && { conflicts: true }),
  }
  const stack = pullRequestStack(current, open.map(info), place?.base ?? null)
  // Built on one that merged by squash or rebase (15.10a): Update branch restacks it. Asked once
  // a commit (restack.ts), so only the chip's first look after a push asks GitHub.
  let restack: BranchPullRequests['restack']
  if (pr.state === 'OPEN' && !pr.isCrossRepository && pr.headRefOid && place?.name) {
    const from = await restackOf(
      (args) => askGh(ghPath, folder, args),
      place.name,
      pr.number,
      pr.headRefOid,
      pr.baseRefName,
    )
    if (!from.ok) restack = { unknown: from.message }
    else if ('past' in from.value) restack = from.value
  }
  return { ok: true, value: { pr: current, stack, ...(restack && { restack }) } }
}

/**
 * A pull request's title and description (15.9: what the branch meant, for the agent fixing its
 * conflicts), or null when `gh` couldn't say.
 */
export async function pullRequestAbout(folder: string, ghPath: string, pr: number): Promise<string | null> {
  const answer = await askGh(ghPath, folder, ['pr', 'view', String(pr), '--json', 'title,body'])
  const about = answer.ok ? parsed<{ title?: string; body?: string }>(answer.value) : null
  if (!about?.title) return null
  return `#${pr} ${about.title}${about.body?.trim() ? `\n\n${about.body.trim()}` : ''}`
}

const CHECK_FIELDS = 'name,workflow,bucket,link'
const BUCKETS = new Set<CheckBucket>(['pass', 'fail', 'pending', 'skipping', 'cancel'])

/**
 * A pull request's checks (15.5), each marked required or not: `gh pr checks`, then again with
 * `--required`, which reads the repo's rulesets as well as its branch protection, without admin.
 * `pr` is its number; left out, the checked-out branch's, found as `gh pr view` finds it. A check
 * is matched by name, as `--required` gives only that. A state `gh` adds later counts as pending.
 */
export async function pullRequestChecks(
  folder: string,
  ghPath: string,
  pr?: number,
  repo?: string,
): Promise<GhAnswer<PullRequestCheck[]>> {
  // A repo named: asked there, not wherever `gh` would pick for the folder (an upstream remote).
  const which = [...(pr === undefined ? [] : [String(pr)]), ...(repo ? ['-R', repo] : [])]
  const [all, required] = await Promise.all([
    askGh(ghPath, folder, ['pr', 'checks', ...which, '--json', CHECK_FIELDS]),
    askGh(ghPath, folder, ['pr', 'checks', ...which, '--required', '--json', 'name']),
  ])
  if (!all.ok) return all
  const list = parsed<{ name: string; workflow?: string; bucket: string; link?: string }[]>(all.value || '[]')
  if (!list) return { ok: false, problem: 'failed', message: 'gh’s answer couldn’t be read.' }
  // Required ones that didn't come leave every check unrequired, so the summary counts them all:
  // a red optional check shows red rather than a red required one showing green.
  const names = new Set(((required.ok && parsed<{ name: string }[]>(required.value || '[]')) || []).map((c) => c.name))
  return {
    ok: true,
    value: list.map((check) => ({
      name: check.name,
      workflow: check.workflow ?? '',
      bucket: BUCKETS.has(check.bucket as CheckBucket) ? (check.bucket as CheckBucket) : 'pending',
      required: names.has(check.name),
      link: check.link ?? '',
    })),
  }
}

/** `branchPullRequestAnswer`, null for no answer as well as none: what the title bar shows. */
export async function branchPullRequest(folder: string, ghPath: string): Promise<BranchPullRequests | null> {
  const answer = await branchPullRequestAnswer(folder, ghPath)
  return answer.ok ? answer.value : null
}

/** A pull request from a branch, as much as 15.2 needs to tell whether the branch merged. */
export interface BranchPullRequest {
  number: number
  state: PullRequestInfo['state']
  /** The commit at the branch's tip when it merged, or now if it hasn't. */
  head: string
  url: string
}

/**
 * Every pull request from `branch` in `repo`'s own GitHub repo (not a fork's of the same name),
 * open, closed and merged, newest first.
 */
export async function branchPullRequests(
  repo: string,
  ghPath: string,
  branch: string,
): Promise<GhAnswer<BranchPullRequest[]>> {
  const fields = 'number,state,headRefOid,isCrossRepository,url'
  const args = ['pr', 'list', '--head', branch, '--state', 'all', '--limit', '20', '--json', fields]
  const answer = await askGh(ghPath, repo, args)
  if (!answer.ok) return answer
  const list = parsed<
    { number: number; state: PullRequestInfo['state']; headRefOid: string; isCrossRepository: boolean; url: string }[]
  >(answer.value || '[]')
  if (!list) return { ok: false, problem: 'failed', message: 'gh’s answer couldn’t be read.' }
  return {
    ok: true,
    value: list
      .filter((pr) => !pr.isCrossRepository)
      .map((pr) => ({ number: pr.number, state: pr.state, head: pr.headRefOid, url: pr.url })),
  }
}

/** One of the repo's pull requests, with the branches it's from and into (15.4b). */
export interface RepoPullRequest extends BranchPullRequest {
  branch: string
  base: string
}

/**
 * The repo's pull requests, and whether GitHub had more than it listed (`cut`): counted before ones
 * from forks are left out, or a full list with a fork in it would look complete (Review 1b).
 */
export interface RepoPullRequests {
  prs: RepoPullRequest[]
  cut: boolean
}

/**
 * How many of the repo's pull requests `repoPullRequests` asks for. A list this long may be cut
 * short (pockagent's own repo had 559), so a branch missing from it may still have one.
 */
export const REPO_PR_LIMIT = 300

/**
 * The repo's latest pull requests, open, merged and closed, in one `gh` call: Branches… and the
 * folder chip's count look each branch up in it rather than asking GitHub about each. Pull requests
 * from forks are left out, since their branch names are another repo's.
 */
export async function repoPullRequests(repo: string, ghPath: string): Promise<GhAnswer<RepoPullRequests>> {
  const fields = 'number,state,headRefName,baseRefName,headRefOid,isCrossRepository,url'
  const limit = String(REPO_PR_LIMIT)
  const answer = await askGh(ghPath, repo, ['pr', 'list', '--state', 'all', '--limit', limit, '--json', fields])
  if (!answer.ok) return answer
  const list = parsed<
    {
      number: number
      state: PullRequestInfo['state']
      headRefName: string
      baseRefName: string
      headRefOid: string
      isCrossRepository: boolean
      url: string
    }[]
  >(answer.value || '[]')
  if (!list) return { ok: false, problem: 'failed', message: 'gh’s answer couldn’t be read.' }
  const prs = list
    .filter((pr) => !pr.isCrossRepository)
    .map((pr) => ({
      number: pr.number,
      state: pr.state,
      head: pr.headRefOid,
      url: pr.url,
      branch: pr.headRefName,
      base: pr.baseRefName,
    }))
  return { ok: true, value: { prs, cut: list.length >= REPO_PR_LIMIT } }
}

/**
 * The open pull requests that deleting `branch` on GitHub would close (Review 1 of Phase 15): ones
 * into it, and ones from it in the repo itself. Asked about this branch alone, however old they are,
 * since the repo's list has only the newest.
 */
export async function openPullRequestsOn(repo: string, ghPath: string, branch: string): Promise<GhAnswer<number[]>> {
  const ask = (side: '--base' | '--head') =>
    askGh(ghPath, repo, ['pr', 'list', '--state', 'open', side, branch, '--json', 'number,isCrossRepository'])
  const [into, from] = await Promise.all([ask('--base'), ask('--head')])
  if (!into.ok) return into
  if (!from.ok) return from
  const read = (json: string) => parsed<{ number: number; isCrossRepository: boolean }[]>(json || '[]')
  const intoList = read(into.value)
  const fromList = read(from.value)
  if (!intoList || !fromList) return { ok: false, problem: 'failed', message: 'gh’s answer couldn’t be read.' }
  const numbers = [...intoList, ...fromList.filter((pr) => !pr.isCrossRepository)].map((pr) => pr.number)
  return { ok: true, value: [...new Set(numbers)].sort((a, b) => a - b) }
}

/**
 * The default branch of `repo` (`owner/name`) as GitHub says it, for default-branch.ts: '' when it
 * has none (an empty repo). Asked with a short timeout, as the branch work merges into waits on it.
 */
export async function repoDefaultBranch(folder: string, ghPath: string, repo: string): Promise<GhAnswer<string>> {
  const answer = await askGh(ghPath, folder, ['repo', 'view', repo, '--json', 'defaultBranchRef'], { timeout: 5_000 })
  if (!answer.ok) return answer
  const said = parsed<{ defaultBranchRef?: { name?: string } | null }>(answer.value || '{}')
  if (!said) return { ok: false, problem: 'failed', message: 'gh’s answer couldn’t be read.' }
  return { ok: true, value: said.defaultBranchRef?.name ?? '' }
}
