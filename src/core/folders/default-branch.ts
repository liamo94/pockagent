import type { GhAnswer } from '@shared/settled'

/**
 * A repo's default branch as GitHub says it (Review 1 of Phase 15). git only knows it from
 * `origin/HEAD`, which a clone sets and a repo made with `git init` and `git remote add` doesn't
 * have, so a repo whose default is `develop` fell back to `main` and its merged branches looked
 * unmerged. GitHub is asked about each repo once an hour (`gh repo view`), never with `git
 * remote set-head -a`, which writes to the repo. With no answer (no `gh`, signed out, offline) it's
 * `defaultRef`'s guess from git as before, and GitHub is asked again after a while.
 */

/** Asks GitHub for `repo`'s (`owner/name`) default branch, from `folder`; null without `gh`. */
export type DefaultBranchAsker = (folder: string, repo: string) => Promise<GhAnswer<string> | null>

/** How long a repo GitHub gave no answer for waits before it's asked again. */
export const ASK_AGAIN_MS = 10 * 60_000
/** How long an answer is kept: an app left running for days still sees a default branch renamed. */
export const KEEP_MS = 60 * 60_000

interface Known {
  at: number
  name: Promise<string | null>
  /** The answer, once it came: a name is kept an hour, null is asked again after ten minutes. */
  said?: string | null
  /** The name GitHub gave last time, while it's asked again: kept if this ask gets no answer. */
  before?: string | null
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
  if (had && (had.said === undefined || now - had.at < (had.said === null ? ASK_AGAIN_MS : KEEP_MS))) return had.name
  const before = had?.said ?? had?.before ?? null
  const entry: Known = { at: now, name: Promise.resolve(null), before }
  entry.name = asker(folder, repo)
    .then((answer) => (answer?.ok && usable(answer.value.trim()) ? answer.value.trim() : null))
    .catch(() => null)
    // Offline an hour on, the name it had stands, for another hour.
    .then((name) => (entry.said = name ?? before))
  known.set(key, entry)
  return entry.name
}

/** What GitHub said `repo`'s default branch is, if it has been asked this run: never asks. */
export function knownDefaultBranch(repo: string): string | null {
  const had = known.get(repo.toLowerCase())
  return had?.said ?? had?.before ?? null
}
