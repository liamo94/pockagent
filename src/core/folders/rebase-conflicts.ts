import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { runGit } from './run-git'

/**
 * A rebase stopped on conflicts (15.9), in git's own terms: which files, what kind, where it is,
 * whether the agent left any markers, and what else it changed. fix-conflicts.ts drives it;
 * nothing here decides anything.
 */

/** How a file conflicts: both changed it, or one side deleted it, or both added it. */
export type ConflictKind = 'both-changed' | 'deleted-on-base' | 'deleted-by-branch' | 'both-added' | 'other'

export interface ConflictedFile {
  path: string
  kind: ConflictKind
  /** One side or the other isn't text (a NUL in its first 8,000 bytes, as git tells). */
  binary: boolean
  /**
   * One side or the other is a link: editing it would write where it points, out of the repo maybe
   * (final review of 15.9b).
   */
  link?: boolean
}

/** `git status --porcelain=v2`'s unmerged XY codes. */
const KINDS: Record<string, ConflictKind> = {
  UU: 'both-changed',
  AA: 'both-added',
  // In a rebase, "us" (X) is the base being rebased onto, "them" (Y) the branch's own commit.
  DU: 'deleted-on-base',
  UD: 'deleted-by-branch',
}

const NO_BLOB = /^0+$/

/** `git status --porcelain=v2 -z`'s entries, untrimmed (a v1 entry can start with a space). */
async function statusEntries(folder: string, untracked: 'no' | 'all'): Promise<string[]> {
  const out = await promisify(execFile)(
    'git',
    ['-c', 'core.fsmonitor=false', 'status', '--porcelain=v2', '-z', `--untracked-files=${untracked}`],
    { cwd: folder, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' }, maxBuffer: 64 * 1024 * 1024 },
  )
  return out.stdout.split('\0')
}

/** Whether a blob has a NUL in its first 8,000 bytes: git's own test for a file that isn't text. */
async function binaryBlob(folder: string, sha: string): Promise<boolean> {
  const text = await runGit(folder, ['cat-file', 'blob', sha]).catch(() => '')
  return text.slice(0, 8000).includes('\0')
}

/** The files in conflict now, from `git status`, each with its kind. */
export async function conflictedFiles(folder: string): Promise<ConflictedFile[]> {
  const files: ConflictedFile[] = []
  for (const entry of await statusEntries(folder, 'no')) {
    if (!entry.startsWith('u ')) continue
    // u <XY> <sub> <m1> <m2> <m3> <mW> <h1> <h2> <h3> <path>
    const fields = entry.split(' ')
    const blobs = fields.slice(7, 10).filter((sha) => !NO_BLOB.test(sha))
    const binary = (await Promise.all(blobs.map((sha) => binaryBlob(folder, sha)))).some(Boolean)
    const link = fields.slice(3, 7).includes('120000')
    files.push({ path: fields.slice(10).join(' '), kind: KINDS[fields[1]!] ?? 'other', binary, ...(link && { link }) })
  }
  return files
}

/** Where a stopped rebase is: the commit it's applying, k of n, and its subject. */
export interface StoppedAt {
  step: number
  steps: number
  commit: string
  subject: string
  /** What it's rebasing onto and the branch's tip before it began, from the rebase's own folder. */
  onto: string
  origHead: string
  /** Where HEAD is: the commits replayed so far. */
  head: string
}

/** Read from the rebase's own folder; null when no rebase is under way. */
export async function stoppedAt(folder: string): Promise<StoppedAt | null> {
  const dir = await runGit(folder, ['rev-parse', '--path-format=absolute', '--git-path', 'rebase-merge'])
  const read = (name: string): Promise<string> =>
    readFile(join(dir, name), 'utf8').then(
      (s) => s.trim(),
      () => '',
    )
  const [step, steps, commit, onto, origHead] = await Promise.all(
    ['msgnum', 'end', 'stopped-sha', 'onto', 'orig-head'].map(read),
  )
  if (!step) return null
  const sha = commit || (await runGit(folder, ['rev-parse', '--verify', '--quiet', 'REBASE_HEAD']).catch(() => ''))
  const subject = sha ? await runGit(folder, ['log', '-1', '--format=%s', sha]).catch(() => '') : ''
  const head = await runGit(folder, ['rev-parse', 'HEAD']).catch(() => '')
  return { step: Number(step), steps: Number(steps), commit: sha, subject, onto: onto!, origHead: origHead!, head }
}

/**
 * The files among `paths` that still have a conflict marker in them, as `git diff --check` finds
 * them ("leftover conflict marker"); a deleted one has none.
 */
export async function markersLeft(folder: string, paths: string[]): Promise<string[]> {
  if (!paths.length) return []
  // It exits 2 when it finds any, saying where on standard output.
  const out = await promisify(execFile)('git', ['diff', '--check', '--', ...paths], {
    cwd: folder,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
    maxBuffer: 64 * 1024 * 1024,
  }).then(
    (r) => r.stdout,
    (error: { stdout?: string }) => error.stdout ?? '',
  )
  const left = new Set<string>()
  for (const line of out.split('\n')) {
    const at = /^(.+):\d+: leftover conflict marker$/.exec(line)
    if (at && paths.includes(at[1]!)) left.add(at[1]!)
  }
  return paths.filter((path) => left.has(path))
}

/** Every changed path (staged, not, new and not ignored, or in conflict): a rename's both. */
export async function changedPaths(folder: string): Promise<Set<string>> {
  const entries = await statusEntries(folder, 'all')
  const paths = new Set<string>()
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!
    if (!entry) continue
    const kind = entry[0]
    // 1 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <path>; 2 … <X><score> <path>, then the old path.
    if (kind === '1') paths.add(entry.split(' ').slice(8).join(' '))
    else if (kind === '2') {
      paths.add(entry.split(' ').slice(9).join(' '))
      paths.add(entries[++i]!)
    } else if (kind === 'u') paths.add(entry.split(' ').slice(10).join(' '))
    else if (kind === '?') paths.add(entry.slice(2))
  }
  return paths
}

/**
 * What each changed path holds now: its content's hash, or `-` when it isn't a file (gone). Taken at
 * the stop and again once the agent's reply ends (`changedOutside`).
 */
export async function worktreeState(folder: string): Promise<Map<string, string>> {
  const state = new Map<string, string>()
  for (const path of await changedPaths(folder)) {
    const data = await readFile(join(folder, path)).catch(() => null)
    state.set(path, data ? createHash('sha1').update(data).digest('hex') : '-')
  }
  return state
}

/**
 * Files changed since the stop (`before`, `worktreeState` then) that aren't among `paths`: the agent
 * went further than the conflicts. One that was already changed at the stop (merged cleanly in the
 * same commit, or a file of yours not tracked) counts only if what it holds changed since.
 */
export async function changedOutside(folder: string, paths: string[], before: Map<string, string>): Promise<string[]> {
  const allowed = new Set(paths)
  const now = await worktreeState(folder)
  const changed = [...now].filter(([path, hash]) => !allowed.has(path) && before.get(path) !== hash).map(([p]) => p)
  // One changed at the stop and now back as git has it.
  const undone = [...before.keys()].filter((path) => !allowed.has(path) && !now.has(path))
  return [...changed, ...undone]
}
