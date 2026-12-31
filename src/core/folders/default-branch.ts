import type { GhAnswer } from '@shared/settled'

/**
 * A repo's default branch as GitHub says it (Review 1 of Phase 15). git only knows it from
 * `origin/HEAD`, which a clone sets and a repo made with `git init` and `git remote add` doesn't
 * have, so a repo whose default is `develop` fell back to `main` and its merged branches looked
 * unmerged. GitHub is asked once per repo for the app's run (`gh repo view`), never `git remote
 * set-head -a`, which writes to the repo. With no answer (no `gh`, signed out, offline) it's
 * `defaultRef`'s guess from git as before, and GitHub is asked again after a while.
 */

/** Asks GitHub for `repo`'s (`owner/name`) default branch, from `folder`; null without `gh`. */
export type DefaultBranchAsker = (folder: string, repo: string) => Promise<GhAnswer<string> | null>

/** How long a repo GitHub gave no answer for waits before it's asked again. */
export const ASK_AGAIN_MS = 10 * 60_000

interface Known {
  at: number
  name: Promise<string | null>
  /** The answer, once it came: a name is kept for the run, null is asked again after a while. */
  said?: string | null
}

let asker: DefaultBranchAsker | null = null
const known = new Map<string, Known>()

/** Sets how GitHub is asked (main, which knows where `gh` is), or null not to ask; forgets answers. */
export function askGitHubForDefaultBranches(ask: DefaultBranchAsker | null): void {
  asker = ask
  known.clear()
}

/** A branch name GitHub could have given: not empty, no spaces, nothing git would read as a ref. */
const usable = (name: string): boolean => !!name && !/\s/.test(name) && !name.startsWith('-') && !name.includes('..')

/**
 * The default branch's name for the GitHub repo `repo` (`owner/name`), asked from `folder`, or null
 * when GitHub couldn't say. Calls at the same time share one ask.
 */
export function githubDefaultBranch(folder: string, repo: string, now = Date.now()): Promise<string | null> {
  if (!asker) return Promise.resolve(null)
  const key = repo.toLowerCase()
  const had = known.get(key)
  if (had && (had.said === undefined || had.said !== null || now - had.at < ASK_AGAIN_MS)) return had.name
  const entry: Known = { at: now, name: Promise.resolve(null) }
  entry.name = asker(folder, repo)
    .then((answer) => (answer?.ok && usable(answer.value.trim()) ? answer.value.trim() : null))
    .catch(() => null)
    .then((name) => (entry.said = name))
  known.set(key, entry)
  return entry.name
}

/** What GitHub said `repo`'s default branch is, if it has been asked this run: never asks. */
export function knownDefaultBranch(repo: string): string | null {
  return known.get(repo.toLowerCase())?.said ?? null
}
