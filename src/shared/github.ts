/**
 * Open on GitHub… (Liam): the linked folder's repo on GitHub, from its git remote. Its branch, the
 * branch's pull request, and the repo's pull requests, issues and Actions.
 */

/** Where the linked folder sits in its repo, from git alone (core/folders/github.ts). */
export interface GitHubPlace {
  /** The repo's page, `https://github.com/owner/repo`. */
  url: string
  /** `owner/repo`. */
  name: string
  /** The branch checked out, or null when it isn't on one. */
  branch: string | null
  /**
   * The branch work merges into: the remote's default, else whichever of `main` and `master` it
   * has. Null when git can't say, and then there are no branch rows rather than wrong ones.
   */
  base: string | null
  /** The branch is on the remote, so its page and a pull request for it exist on GitHub. */
  pushed: boolean
  /**
   * The repo a fork was made from, when an `upstream` remote is on GitHub: pull requests go there,
   * from `owner:branch`.
   */
  upstream: { name: string; url: string } | null
  /** The folder inside the repo, as `apps/web`, or '' at its top. */
  path: string
}

/** The branch's latest pull request, from GitHub's `gh`. */
export interface PullRequestInfo {
  number: number
  title: string
  url: string
  state: 'OPEN' | 'MERGED' | 'CLOSED'
  draft: boolean
  /** The branch it merges into, and the branch it's from. */
  base: string
  head: string
  /** From a fork, whose branch names aren't this repo's. */
  fork: boolean
  /** How its checks are going (shared/git.ts `checksSummary`), or null with none or not asked. */
  checks: 'passing' | 'failing' | 'pending' | null
  /** Each check, required ones marked (15.5): only for the branch's own pull request, or once asked. */
  checkList?: PullRequestCheck[]
  /** It conflicts with its base (GitHub's DIRTY): only known for the branch's own pull request. */
  conflicts?: boolean
}

/**
 * How a check is going, in GitHub's own words: the `bucket` `gh pr checks` sorts each state into.
 * `cancel` is a check stopped before it finished, which isn't a failure (pockagent's own macOS job
 * is cancelled when GitHub has no Mac for it).
 */
export type CheckBucket = 'pass' | 'fail' | 'pending' | 'skipping' | 'cancel'

/** One check on a pull request (15.5), from `gh pr checks`. */
export interface PullRequestCheck {
  name: string
  /** The Actions workflow it's a job of, or '' for a status another service set. */
  workflow: string
  bucket: CheckBucket
  /** The repo's rules (branch protection or a ruleset) need it to pass before a merge. */
  required: boolean
  /** Its run's page. */
  link: string
}

/** What Fix it sends (15.7): the message, and the checks' log as a page attached to it. */
export interface FixIt {
  text: string
  /**
   * The failing lines, each check's name, workflow and link with them: all of it the CI's, so
   * it goes as a page from GitHub, which the model reads as outside text, not in the message. A
   * chat that read one asks before its tools that do (group B review).
   */
  log: { title: string; url: string; markdown: string }
}

/** Whether the branch is one a pull request could come from: on the remote, and not the base. */
export const onPushedBranch = (place: GitHubPlace): boolean =>
  place.branch !== null && place.base !== null && place.branch !== place.base && place.pushed

export type GitHubLinkKind =
  'repo' | 'folder' | 'branch' | 'pull-request' | 'new-pull-request' | 'pulls' | 'issues' | 'actions'

export interface GitHubLink {
  kind: GitHubLinkKind
  label: string
  url: string
}

/**
 * The GitHub repo a remote's address points at, or null for one elsewhere: `git@github.com:o/r.git`,
 * `https://github.com/o/r`, `ssh://git@github.com/o/r.git`, with or without a user or token.
 */
export function githubRepo(remote: string): { name: string; url: string } | null {
  const match =
    /^(?:(?:https?|ssh|git):\/\/(?:[^@/]+@)?github\.com(?::\d+)?\/|[^@\s]+@github\.com:)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(
      remote.trim(),
    )
  if (!match) return null
  const name = `${match[1]}/${match[2]}`
  return { name, url: `https://github.com/${name}` }
}

/** A branch or path in a link: each part encoded, the slashes kept, as GitHub's own links have them. */
const segments = (path: string): string => path.split('/').map(encodeURIComponent).join('/')

/**
 * What ⌘K's Open on GitHub… lists, in order. `pr` is the branch's pull request, once `gh` has said:
 * a merged or closed one is shown as that, rather than offering a new one.
 */
export function githubLinks(place: GitHubPlace, pr: PullRequestInfo | null = null): GitHubLink[] {
  const { url, branch, base, path } = place
  const links: GitHubLink[] = [{ kind: 'repo', label: place.name, url }]
  // The folder on the branch once it's pushed; before that, as GitHub has it, on the base.
  const ref = place.pushed && branch ? branch : (base ?? 'HEAD')
  if (path) {
    const name = path.split('/').at(-1)!
    links.push({ kind: 'folder', label: `${name} on ${ref}`, url: `${url}/tree/${segments(ref)}/${segments(path)}` })
  }
  if (branch && onPushedBranch(place)) {
    links.push({ kind: 'branch', label: `Branch ${branch}`, url: `${url}/tree/${segments(branch)}` })
    const into = place.upstream ?? { url, name: place.name }
    // From a fork, GitHub names the branch with its owner: `you:branch`.
    const from = place.upstream ? `${place.name.split('/')[0]}:${segments(branch)}` : segments(branch)
    links.push(
      pr
        ? {
            kind: 'pull-request',
            label: `#${pr.number} ${pr.title}${pr.state === 'OPEN' ? '' : ` (${pr.state.toLowerCase()})`}`,
            url: pr.url,
          }
        : {
            kind: 'new-pull-request',
            label: `New pull request for ${branch}${place.upstream ? ` into ${into.name}` : ''}`,
            url: `${into.url}/compare/${segments(base!)}...${from}?expand=1`,
          },
    )
  }
  links.push(
    { kind: 'pulls', label: 'Pull requests', url: `${url}/pulls` },
    { kind: 'issues', label: 'Issues', url: `${url}/issues` },
    { kind: 'actions', label: 'Actions', url: `${url}/actions` },
  )
  return links
}
