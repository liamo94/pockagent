import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { BranchRef, KeptStash, SwitchResult } from '@shared/git'
import { hooksIn, needsGit } from './run-git'
import { underWay } from './update-branch'

/**
 * Switching branches with your changes in the way (15.10b): Stash and switch, and your changes
 * offered back when you switch back. A separate agent tried to break the first design, with real
 * git; each rule here is something it found:
 * - Ignored files are never written over (`--no-overwrite-ignore`): a plain `git switch` replaces
 *   an ignored `.env` that the other branch tracks, without a word. Stashing doesn't take ignored
 *   files, so those stop it, named.
 * - Our stash is found by a token of its own in its message, and its parent checked to be the
 *   commit we were on: the stash list is every worktree's, and `stash push` with nothing it can take
 *   (changes only in a submodule) adds no entry, so "the newest with our words" could be an old one.
 * - git drops a stash only by position, which moves when another worktree stashes. So it's dropped
 *   by position read just before, and if git says it dropped another, that one's stored back.
 * - Changes come back only onto a clean tree, after a dry run (`merge-tree`) says they apply
 *   without a conflict: a conflicted `stash apply` leaves a half-applied tree that can't be undone
 *   without losing what else was there. A conflict leaves everything as it is, the stash kept.
 * - Never mid-rebase or mid-merge (stashing then would throw the merge away), nor on no branch,
 *   whose stash couldn't be offered back on one.
 * - git speaks English (`LC_ALL=C`), so what it refused can be read.
 */

const run = promisify(execFile)
const ENV = { GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' }
const SAFE = ['-c', 'core.fsmonitor=false']
/** What our stashes say after git's "On <branch>: ", with an id of their own after it. */
const TOKEN = 'pockagent stash'
/** Past this many files not tracked, a stash is too slow to start from a click (`node_modules`). */
const MAX_UNTRACKED = 5000

interface Ran {
  ok: boolean
  out: string
  err: string
}

async function git(cwd: string, args: string[], timeout = 30_000): Promise<Ran> {
  try {
    const { stdout, stderr } = await run('git', [...SAFE, ...hooksIn(cwd), ...args], {
      cwd,
      timeout,
      env: { ...process.env, ...ENV },
      maxBuffer: 64 * 1024 * 1024,
    })
    return { ok: true, out: stdout, err: stderr }
  } catch (error) {
    const { stdout = '', stderr = '' } = error as { stdout?: string; stderr?: string }
    return { ok: false, out: stdout, err: stderr || (error as Error).message }
  }
}

/** git's own words for what went wrong: its first `error:` or `fatal:` line, else its last. */
function said(err: string): string {
  const lines = err.split('\n').map((l) => l.trim())
  const line = lines.find((l) => /^(error|fatal):/.test(l)) ?? lines.filter((l) => l && !l.startsWith('hint:')).at(-1)
  return (line ?? 'it failed').replace(/^(error|fatal):\s*/, '')
}

async function must(cwd: string, args: string[], timeout?: number): Promise<string> {
  const ran = await git(cwd, args, timeout)
  if (!ran.ok) throw new Error(`git ${args[0]}: ${said(ran.err)}`)
  return ran.out
}

/** The files git named, tab-indented, under a "would be overwritten by checkout" line. */
export function inTheWay(err: string): string[] {
  const files: string[] = []
  let listing = false
  for (const line of err.split('\n')) {
    if (/would be overwritten by checkout:$/.test(line)) listing = true
    else if (listing && line.startsWith('\t')) files.push(line.slice(1))
    else listing = false
  }
  return files
}

interface Entry {
  n: number
  sha: string
  subject: string
  at: number
}

/** The repo's stashes, newest first, by position now. */
async function stashes(folder: string): Promise<Entry[]> {
  const out = await must(folder, ['stash', 'list', '--format=%H%x1f%gs%x1f%ct'])
  return out
    .split('\n')
    .filter(Boolean)
    .map((line, n) => {
      const [sha, subject, at] = line.split('\x1f') as [string, string, string]
      return { n, sha, subject, at: Number(at) * 1000 }
    })
}

/** How many files a stash holds, the ones not tracked included. */
async function filesIn(folder: string, sha: string): Promise<number> {
  const out = await git(folder, ['stash', 'show', '--include-untracked', '--name-only', sha])
  return out.ok ? out.out.split('\n').filter(Boolean).length : 0
}

/** The newest of our stashes made on `branch`, offered back there. */
export async function keptOn(folder: string, branch: string): Promise<KeptStash | null> {
  const entry = (await stashes(folder).catch(() => [])).find((e) => e.subject.startsWith(`On ${branch}: ${TOKEN} `))
  if (!entry) return null
  return { sha: entry.sha, branch, at: entry.at, files: await filesIn(folder, entry.sha) }
}

/**
 * Drops the stash `sha`, by its position read just before. If git dropped another (one pushed in
 * between, from another worktree), that one's stored back as it was.
 */
async function drop(folder: string, sha: string): Promise<void> {
  const entry = (await stashes(folder)).find((e) => e.sha === sha)
  if (!entry) return
  const out = await must(folder, ['stash', 'drop', `stash@{${entry.n}}`])
  const dropped = /\(([0-9a-f]{7,})\)/.exec(out)?.[1]
  if (dropped && !sha.startsWith(dropped) && !dropped.startsWith(sha)) {
    const subject = (await must(folder, ['log', '-1', '--format=%s', dropped])).trim()
    await must(folder, ['stash', 'store', '-m', subject, dropped])
  }
}

/** The local branch a switch to `branch` lands on: `origin/x` makes `x`. */
const landsOn = (branch: Pick<BranchRef, 'name' | 'remote'>): string =>
  branch.remote ? branch.name.slice(branch.name.indexOf('/') + 1) : branch.name

/**
 * Switches the folder's repo to `branch`, your changes coming along as `git switch` carries them.
 * When they'd be lost, or an ignored file written over, nothing changes and it says which files.
 * Once there, a stash of ours made on that branch is offered back (`kept`).
 */
export async function switchTo(folder: string, branch: Pick<BranchRef, 'name' | 'remote'>): Promise<SwitchResult> {
  if (branch.name.startsWith('-')) throw new Error('That isn’t a branch.')
  const name = landsOn(branch)
  const ran = await git(folder, [
    'switch',
    '--no-overwrite-ignore',
    ...(branch.remote ? ['--track', branch.name] : [branch.name]),
  ])
  if (!ran.ok) {
    const files = inTheWay(ran.err)
    if (!files.length) throw new Error(`git switch: ${said(ran.err)}`)
    const checked = await git(folder, ['check-ignore', '--no-index', '--', ...files])
    const ignored = checked.out.split('\n').filter(Boolean)
    return { state: 'in-the-way', branch: name, files, ignored }
  }
  const kept = await keptOn(folder, name)
  return { state: 'switched', branch: name, ...(kept && { kept }) }
}

/**
 * Stashes your changes, files not tracked included, then switches. If the switch fails even so,
 * they're put back as they were. Refuses on no branch, mid-rebase or merge, with ignored files in
 * the way, or with too many files not tracked.
 */
export async function stashAndSwitch(
  folder: string,
  branch: Pick<BranchRef, 'name' | 'remote'>,
): Promise<SwitchResult> {
  if (branch.name.startsWith('-')) throw new Error('That isn’t a branch.')
  const from = (await must(folder, ['branch', '--show-current'])).trim()
  if (!from) throw new Error('The folder isn’t on a branch, so its changes couldn’t be offered back on one.')
  const doing = await underWay(folder)
  if (doing) throw new Error(`There’s ${doing} under way here. Finish it or abort it first.`)
  const untracked = (await must(folder, ['ls-files', '--others', '--exclude-standard', '-z'])).split('\0').length - 1
  if (untracked > MAX_UNTRACKED)
    throw new Error(
      `There are ${untracked.toLocaleString('en')} files here git doesn’t track, too many to stash from a click. Ignore or commit them first.`,
    )
  const head = (await must(folder, ['rev-parse', 'HEAD'])).trim()
  const id = randomUUID().slice(0, 8)
  // No time limit that would kill git halfway through a stash.
  await must(folder, ['stash', 'push', '--include-untracked', '-m', `${TOKEN} ${id}`], 0)
  const entry = (await stashes(folder)).find((e) => e.subject === `On ${from}: ${TOKEN} ${id}`)
  // Nothing it could stash (changes only in a submodule): the switch says what's in the way.
  if (!entry) return switchTo(folder, branch)
  if ((await must(folder, ['rev-parse', `${entry.sha}^1`])).trim() !== head)
    throw new Error(`The stash isn’t on the commit you were on. It’s kept: git stash list shows “${entry.subject}”.`)
  const files = await filesIn(folder, entry.sha)
  const switched = await switchTo(folder, branch).catch((error: Error) => error)
  if (switched instanceof Error || switched.state === 'in-the-way') {
    const why =
      switched instanceof Error
        ? switched.message
        : `files would still be lost (${switched.files.slice(0, 3).join(', ')})`
    const back = await git(folder, ['stash', 'apply', '--index', entry.sha])
    if (!back.ok)
      throw new Error(
        `Couldn’t switch (${why}), and putting your changes back failed too: they’re in git stash list as “${entry.subject}”.`,
      )
    await drop(folder, entry.sha)
    throw new Error(`Couldn’t switch (${why}). Your changes are back as they were.`)
  }
  return { ...switched, stashed: { from, files } }
}

/**
 * Puts the stash `sha` back here and drops it: only onto a clean tree, and only when a dry run says
 * it applies without a conflict. Resolves to how many files came back, and whether as unstaged
 * changes (its staged ones conflicted in the index).
 */
export async function bringBack(folder: string, sha: string): Promise<{ files: number; unstaged: boolean }> {
  await needsGit(2, 40, 'Bringing changes back')
  const top = (await must(folder, ['rev-parse', '--show-toplevel'])).trim()
  const entry = (await stashes(top)).find((e) => e.sha === sha)
  if (!entry) throw new Error('Those changes aren’t in the stash list any more.')
  const doing = await underWay(top)
  if (doing) throw new Error(`There’s ${doing} under way here. Finish it or abort it first.`)
  if ((await must(top, ['status', '--porcelain', '--untracked-files=all'])).trim())
    throw new Error('There are changes here already. Commit or stash them first, so the two don’t mix.')
  const head = (await must(top, ['rev-parse', 'HEAD'])).trim()
  if ((await must(top, ['rev-parse', `${sha}^1`])).trim() !== head) {
    const dry = await git(top, [
      'merge-tree',
      '--write-tree',
      '--name-only',
      '--no-messages',
      `--merge-base=${sha}^1`,
      'HEAD',
      sha,
    ])
    if (!dry.ok) {
      const files = dry.out.split('\n').slice(1).filter(Boolean)
      if (!files.length) throw new Error(`git merge-tree: ${said(dry.err)}`)
      throw new Error(
        `They’d conflict with what’s here now, in ${files.slice(0, 3).join(', ')}${files.length > 3 ? ` and ${files.length - 3} more` : ''}. Nothing changed: they’re kept in git stash list as “${entry.subject}”.`,
      )
    }
  }
  // Its files not tracked go back as they were: one there already now stops it.
  if ((await git(top, ['rev-parse', '--verify', '--quiet', `${sha}^3`])).ok) {
    const paths = (await must(top, ['ls-tree', '-r', '-z', '--name-only', `${sha}^3`])).split('\0').filter(Boolean)
    const there = paths.filter((p) => existsSync(join(top, p)))
    if (there.length)
      throw new Error(
        `${there.slice(0, 3).join(', ')} ${there.length === 1 ? 'is' : 'are'} here already. Nothing changed: the changes are kept in git stash list as “${entry.subject}”.`,
      )
  }
  let applied = await git(top, ['stash', 'apply', '--index', sha])
  let unstaged = false
  // Its staged changes conflict in the index: git changed nothing, and they come back unstaged.
  if (!applied.ok && /conflicts in index|without --index/i.test(applied.err)) {
    applied = await git(top, ['stash', 'apply', sha])
    unstaged = true
  }
  if (!applied.ok)
    throw new Error(
      `git stash apply: ${said(applied.err)} The changes are kept in git stash list as “${entry.subject}”.`,
    )
  const files = await filesIn(top, sha)
  await drop(top, sha)
  return { files, unstaged }
}
