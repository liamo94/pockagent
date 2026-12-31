import { repoRootOf } from '../ai/harness/trust'
import { runGit as git } from './run-git'
import { defaultRef } from './settled'

/**
 * What /code-review and /security-review look at (core/ai/review.ts): the changes not committed
 * yet, if there are any, as Claude Code's /code-review and Codex's review start from; otherwise the
 * branch's commits since it left `base`, its pull request's base or the repo's default branch.
 * Only the folder's, so a project in a bigger repo doesn't review the rest.
 */
export type ReviewTarget = { type: 'uncommitted' } | { type: 'branch'; branch: string; base: string }

/** The most of a diff that's attached: past it, a line says how much more there was. */
export const MAX_DIFF = 200_000

/**
 * What a review of `folder` looks at, or null when there's nothing: no changes, and no commits on
 * the branch that `prBase` (or the default branch) doesn't have. Null outside git too.
 */
export async function reviewTarget(folder: string, prBase?: string | null): Promise<ReviewTarget | null> {
  const repo = repoRootOf(folder)
  if (!repo) return null
  const status = await git(folder, ['status', '--porcelain', '--', '.']).catch(() => '')
  if (status.trim()) return { type: 'uncommitted' }
  const base = (prBase && (await resolved(folder, prBase))) || shortRef(await defaultRef(repo).catch(() => null))
  if (!base) return null
  const ahead = await git(folder, ['rev-list', '--count', `${base}..HEAD`, '--', '.']).catch(() => '0')
  if (Number(ahead.trim()) === 0) return null
  const branch = (await git(folder, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => 'HEAD')).trim()
  return { type: 'branch', branch, base }
}

/** The branch's changes since it left `base`, as a diff (`base...HEAD`), cut at MAX_DIFF. */
export async function branchDiff(folder: string, base: string): Promise<string> {
  return cut(await git(folder, ['diff', `${base}...HEAD`, '--', '.']))
}

/** `diff` cut at MAX_DIFF, saying how much more there was. */
export function cut(diff: string): string {
  if (diff.length <= MAX_DIFF) return diff
  const more = diff.length - MAX_DIFF
  return `${diff.slice(0, MAX_DIFF)}\n\n[Cut here: the diff goes on for ${more.toLocaleString('en')} more characters.]\n`
}

/** A pull request's base, as a branch here: the remote's copy where there is one. */
async function resolved(folder: string, branch: string): Promise<string | null> {
  for (const ref of [`origin/${branch}`, branch]) {
    const there = await git(folder, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).then(
      () => true,
      () => false,
    )
    if (there) return ref
  }
  return null
}

/** `refs/remotes/origin/main` as `origin/main`, `refs/heads/main` as `main`. */
export const shortRef = (ref: string | null): string | null =>
  ref ? ref.replace(/^refs\/remotes\//, '').replace(/^refs\/heads\//, '') : null
