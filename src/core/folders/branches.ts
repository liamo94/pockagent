import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { branchNameProblem, type BranchRef, type BranchStatus } from '@shared/git'

const run = promisify(execFile)

/**
 * The linked folder's branch (Liam): what the header's branch chip shows, and ⌘K's Switch branch…,
 * Pull and New branch, each a git command you'd run in a terminal, only when you pick it.
 */

/** How long a git command that only reads the repo gets. */
const QUICK = 10_000
/** A fetch or pull talks to the remote, which can be slow. */
const NETWORK = 120_000

/** The first `error:` or `fatal:` line git wrote, in words for the toast. */
function gitSaid(stderr: string): string | null {
  const lines = stderr.split('\n').map((l) => l.trim())
  if (lines.some((l) => l.includes('would be overwritten by checkout')))
    return 'Your changes to files that differ on that branch would be lost. Commit or stash them first.'
  if (lines.some((l) => /Not possible to fast-forward|Diverging branches/i.test(l)))
    return 'This branch and its upstream have both moved on, so it can’t just catch up. Merge or rebase it in a terminal.'
  const line = lines.find((l) => /^(error|fatal):/.test(l))
  if (line) return line.replace(/^(error|fatal):\s*/, '')
  // Not a `hint:`, which says what to try next rather than what went wrong.
  return lines.filter((l) => l && !l.startsWith('hint:')).at(-1) ?? null
}

/**
 * Without the repo's own `core.fsmonitor`, a command its config names that `git status` would run:
 * linking a folder you downloaded mustn't run its code, and the chip asks every 15 seconds.
 */
const SAFE = ['-c', 'core.fsmonitor=false']

/**
 * No prompt for a password: with no terminal to ask in, a fetch that needs one fails instead. No
 * optional locks, as VS Code asks: the chip's `git status` would otherwise take index.lock now and
 * then, and a harness committing in the same repo at that moment would fail.
 */
const ENV = { GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' }

async function git(cwd: string, args: string[], timeout = QUICK): Promise<string> {
  try {
    const env = { ...process.env, ...ENV }
    return (await run('git', [...SAFE, ...args], { cwd, timeout, env, maxBuffer: 8 * 1024 * 1024 })).stdout
  } catch (error) {
    const said = gitSaid((error as { stderr?: string }).stderr ?? '')
    throw new Error(said ? `git ${args[0]}: ${said}` : `git ${args[0]} failed.`, { cause: error })
  }
}

/** `git status --porcelain=v2 --branch -z` as a status, without the repo's folder. */
export function parseStatus(out: string): Omit<BranchStatus, 'root'> {
  const status: Omit<BranchStatus, 'root'> = {
    branch: null,
    commit: null,
    upstream: null,
    ahead: 0,
    behind: 0,
    changed: 0,
  }
  const entries = out.split('\0')
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!
    const header = /^# branch\.(\w+) (.*)$/.exec(entry)
    if (header) {
      const [, key, value] = header as unknown as [string, string, string]
      if (key === 'oid') status.commit = value === '(initial)' ? null : value.slice(0, 7)
      else if (key === 'head') status.branch = value === '(detached)' ? null : value
      else if (key === 'upstream') status.upstream = value
      else if (key === 'ab') {
        const ab = /^\+(\d+) -(\d+)$/.exec(value)
        if (ab) [status.ahead, status.behind] = [Number(ab[1]), Number(ab[2])]
      }
    } else if (/^[12u?] /.test(entry)) {
      status.changed++
      // A rename's or copy's old path comes after it, as its own entry.
      if (entry[0] === '2') i++
    }
  }
  return status
}

/** The folder's branch and how it stands, or null outside a git repo. */
export async function branchStatus(folder: string): Promise<BranchStatus | null> {
  try {
    const [root, out] = await Promise.all([
      git(folder, ['rev-parse', '--show-toplevel']),
      git(folder, ['status', '--porcelain=v2', '--branch', '-z']),
    ])
    return { root: root.trim(), ...parseStatus(out) }
  } catch {
    return null
  }
}

const FIELD = '%1f'
/** `git for-each-ref`'s fields, one ref a line. */
const FORMAT = ['%(refname)', '%(committerdate:unix)', '%(HEAD)', '%(worktreepath)', '%(upstream)'].join(FIELD)
/** Past this many, the oldest aren't listed. */
const MAX_BRANCHES = 300

/**
 * The repo's branches, the one checked out first, then the rest newest first, then the ones only on
 * a remote (newest first) that switching to makes a local branch of. Empty outside a repo; rejects
 * when git can't list them (a huge repo past the time limit), rather than saying there's no repo.
 */
export async function listBranches(folder: string): Promise<BranchRef[]> {
  const root = await git(folder, ['rev-parse', '--show-toplevel']).then(
    (r) => r.trim(),
    () => null,
  )
  if (root === null) return []
  const out = await git(folder, [
    'for-each-ref',
    '--sort=-committerdate',
    `--format=${FORMAT}`,
    'refs/heads',
    'refs/remotes',
  ])
  const rows = out
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split('\x1f') as [string, string, string, string, string])
  const local: BranchRef[] = []
  const tracked = new Set<string>()
  for (const [ref, at, head, worktree, upstream] of rows) {
    if (!ref.startsWith('refs/heads/')) continue
    const name = ref.slice('refs/heads/'.length)
    if (upstream) tracked.add(upstream)
    const current = head === '*'
    local.push({
      name,
      remote: false,
      current,
      elsewhere: !current && worktree ? worktree : null,
      at: Number(at) * 1000,
    })
  }
  const names = new Set(local.map((b) => b.name))
  const remote: BranchRef[] = []
  for (const [ref, at] of rows) {
    if (!ref.startsWith('refs/remotes/') || ref.endsWith('/HEAD') || tracked.has(ref)) continue
    const name = ref.slice('refs/remotes/'.length)
    // `origin/feature` when you have `feature` already: switching to `feature` is the same.
    if (names.has(name.slice(name.indexOf('/') + 1))) continue
    remote.push({ name, remote: true, current: false, elsewhere: null, at: Number(at) * 1000 })
  }
  // Worktrees name their folder as git wrote it; ours is the same top folder, so it never shows.
  for (const b of local) if (b.elsewhere === root) b.elsewhere = null
  return [...local.filter((b) => b.current), ...local.filter((b) => !b.current), ...remote].slice(0, MAX_BRANCHES)
}

/**
 * Switches the folder's repo to `branch`, carrying your changes as `git switch` does (it refuses
 * when they'd be lost). One only on a remote becomes a local branch that tracks it.
 */
export async function switchBranch(folder: string, branch: Pick<BranchRef, 'name' | 'remote'>): Promise<void> {
  if (branch.name.startsWith('-')) throw new Error('That isn’t a branch.')
  await git(folder, branch.remote ? ['switch', '--track', branch.name] : ['switch', branch.name], 30_000)
}

/** Makes a new branch where you are and switches to it, your changes coming along. */
export async function newBranch(folder: string, name: string): Promise<void> {
  const problem = branchNameProblem(name)
  if (problem) throw new Error(problem)
  await git(folder, ['switch', '-c', name], 30_000)
}

/** Fetches the branch's remote, so how far behind it is is up to date. */
export async function fetchRemote(folder: string): Promise<void> {
  await git(folder, ['fetch', '--prune', '--quiet'], NETWORK)
}

/**
 * Pulls the branch's upstream, only fast-forwarding: never a merge commit or a conflict to sort out,
 * so nothing it does needs undoing. Resolves to how many commits came in.
 */
export async function pullBranch(folder: string): Promise<{ branch: string; upstream: string; commits: number }> {
  const status = await branchStatus(folder)
  if (!status) throw new Error('The folder isn’t in a git repo.')
  if (!status.branch) throw new Error('The repo isn’t on a branch, so there’s nothing to pull into.')
  if (!status.upstream) throw new Error(`${status.branch} has no upstream to pull from. Push it first.`)
  const before = (await git(folder, ['rev-parse', 'HEAD'])).trim()
  await git(folder, ['pull', '--ff-only', '--quiet'], NETWORK)
  const commits = Number((await git(folder, ['rev-list', '--count', `${before}..HEAD`])).trim())
  return { branch: status.branch, upstream: status.upstream, commits }
}
